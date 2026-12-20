import { assertEquals } from '@std/assert';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    INVITATION_STATES,
    type InvitationState,
} from '../shared/types.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { handleRequest } from '../api/api.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import type { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter } from '../api/db.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { apiRequest, invitationLatched } from './http-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { acceptBodyOf } from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';

// An invitee's PUT names its invitation by organization and
// identity. No PUT creates an invitation, so one never
// written is absent (404), its If-Match ignored. An
// organization that was never written holds no invitation,
// so the PUT answers as it does at a real organization that
// never invited the identity. A different answer would tell
// the caller which organization ids exist.

const AT = '2026-01-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const ANSWERED_AT = '2026-01-01T00:00:01.000000Z';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
// A real organization that invites no one here.
const ACME = 'CCkXKtkZJElUSLJJQsaXSw';
// A well-formed organization id no write names.
const UNWRITTEN_ORGANIZATION = 'UnwrittenId0000000000A';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'toccYYkLEABmlbpHJalgtQ';
const COLLEAGUE = 'DDlYLula0KFVmTKKRtbYtA';
const STARK_ADMIN = 'EEmZMvmb1LGWnULLSucZuQ';

async function seedWorld(): Promise<BackedDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedOrganizationDocument(db, STARK, 'Stark');
    await seedOrganizationDocument(db, WAYNE, 'Wayne');
    await seedOrganizationDocument(db, ACME, 'Acme');
    await seedSeat(db, WAYNE, TONY, 'admin', AT);
    await seedPersonIdentity(db, SARAH, {
        name: 'Sarah', email: 'sarah@x.com', phone: '', bio: '',
    });
    await seedSeat(db, STARK, SARAH, 'member', AT);
    await seedSeat(db, STARK, COLLEAGUE, 'member', AT);
    await seedSeat(db, STARK, STARK_ADMIN, 'admin', AT);
    const invited = await mailHandler(alwaysSent).handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + WAYNE + '/invitations/',
        token: await organizationToken(TONY, WAYNE),
        body: { email: 'sarah@x.com', at: AT, expiresAt: EXPIRES_AT },
    }));
    assertEquals(invited.status, 201);
    return db;
}

// A membership PUT's body for one state: an accept names
// its type and its member PII.
function bodyFor(state: InvitationState): Record<string, unknown> {
    return state === 'accepted'
        ? { ...acceptBodyOf(ANSWERED_AT), type: 'member' }
        : { state, at: ANSWERED_AT };
}

// Sarah accepts the invitation at `organization` under the
// If-Match of her pending invitation from Wayne.
async function acceptedAt(
    db: DbAdapter,
    organization: string,
): Promise<{ readonly status: number; readonly error: unknown }> {
    const latched = await invitationLatched(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + SARAH + '/invitations/'
            + membershipNameOf(WAYNE, SARAH),
        token: await organizationToken(SARAH, STARK),
        body: acceptBodyOf(ANSWERED_AT),
    }));
    const response = await handleRequest(db, new Request(
        latched.url.replace(
            membershipNameOf(WAYNE, SARAH),
            membershipNameOf(organization, SARAH),
        ),
        latched,
    ));
    const document: unknown = await response.json();
    return {
        status: response.status,
        error: typeof document === 'object' && document !== null
            && 'error' in document
            ? document.error
            : undefined,
    };
}

Deno.test('an invitation at a real organization that never'
    + ' invited answers 404', async () => {
    const db = await seedWorld();
    const before = (await ownerPairsOf(db)).length;
    assertEquals(await acceptedAt(db, ACME), {
        status: 404,
        error: 'Not found: invitations/'
            + membershipNameOf(ACME, SARAH),
    });
    assertEquals((await ownerPairsOf(db)).length, before);
});

Deno.test('an invitation at an absent organization answers as'
    + ' an absent invitation does', async () => {
    const db = await seedWorld();
    const before = (await ownerPairsOf(db)).length;
    assertEquals(await acceptedAt(db, UNWRITTEN_ORGANIZATION), {
        status: 404,
        error: 'Not found: invitations/'
            + membershipNameOf(UNWRITTEN_ORGANIZATION, SARAH),
    });
    assertEquals((await ownerPairsOf(db)).length, before);
});

Deno.test('a PUT on her own membership never written is 404'
    + ' and stores nothing', async () => {
    const db = await seedWorld();
    const token = await organizationToken(SARAH, STARK);
    const name = membershipNameOf(ACME, SARAH);
    const before = (await ownerPairsOf(db)).length;
    for (const state of INVITATION_STATES) {
        const response = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/identities/' + SARAH + '/invitations/' + name,
            token,
            body: bodyFor(state),
            headers: { 'If-Match': '"' + generateIdentifier() + '"' },
        }));
        assertEquals(
            { status: response.status, body: await response.json() },
            {
                status: 404,
                body: { error: 'Not found: invitations/' + name },
            },
            state,
        );
    }
    assertEquals((await ownerPairsOf(db)).length, before);
});

// The nest's PUT is in order: the gate refuses a create
// precondition before any head is read, so a held name and
// a name never written answer alike.
Deno.test('her own nest takes only If-Match, at the gate',
async () => {
    const db = await seedWorld();
    const token = await organizationToken(SARAH, STARK);
    const before = (await ownerPairsOf(db)).length;
    for (const organization of [WAYNE, ACME]) {
        const path = '/identities/' + SARAH + '/invitations/'
            + membershipNameOf(organization, SARAH);
        for (const state of INVITATION_STATES) {
            const response = await handleRequest(db, apiRequest({
                method: 'PUT',
                path,
                token,
                body: bodyFor(state),
                headers: { 'If-None-Match': '*' },
            }));
            assertEquals(
                {
                    status: response.status,
                    body: await response.json(),
                },
                {
                    status: 400,
                    body: { error: 'PUT ' + path + ' requires If-Match' },
                },
                organization + ', ' + state,
            );
        }
    }
    assertEquals((await ownerPairsOf(db)).length, before);
});

Deno.test("a co-member's PUT on a colleague's nest is 403,"
    + ' with an invitation there or without', async () => {
    const db = await seedWorld();
    const before = (await ownerPairsOf(db)).length;
    const results = [];
    for (const caller of [COLLEAGUE, STARK_ADMIN]) {
        for (const organization of [WAYNE, ACME]) {
            const name = membershipNameOf(organization, SARAH);
            const response = await handleRequest(db, apiRequest({
                method: 'PUT',
                path: '/identities/' + SARAH + '/invitations/' + name,
                token: await organizationToken(caller, STARK),
                body: acceptBodyOf(ANSWERED_AT),
                headers: {
                    'If-Match': '"' + generateIdentifier() + '"',
                },
            }));
            const document: unknown = await response.json();
            results.push({
                status: response.status,
                error: typeof document === 'object'
                    && document !== null && 'error' in document
                    ? document.error
                    : undefined,
            });
        }
    }
    assertEquals(results, Array(4).fill({
        status: 403,
        error: 'forbidden: only the invitee may accept',
    }));
    assertEquals((await ownerPairsOf(db)).length, before);
});
