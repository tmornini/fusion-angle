import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { seedOrganizationDocument } from
    './test-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { firstProviderModel } from './member-fixtures.ts';
import { ACCEPT_PII, acceptBodyOf } from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';
import {
    apiRequest,
    assertPartsAreHeads,
    deliveryEventsOf,
    membershipJoinReader,
    invitationLatched,
    partBodiesOf,
    partsOf,
} from './http-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    INVITATION_STATES,
    SYSTEM_MEMBER_ID,
    type InvitationDelivery,
    type MembershipEntity,
    type MembershipReadEntity,
} from '../shared/types.ts';

const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const ORG = 'AjdvjuECVZEgZoFajaIEkg';
const MALFORMED =
    'membership-id must be two identifiers joined by'
    + ' one colon';
const LAST_ADMIN =
    'the last accepted admin cannot be removed'
    + ' or demoted';
const SERVICE_ADMIN =
    'an AI or service member cannot be an organization'
    + ' admin';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';

function itemPath(
    nest: 'organizations' | 'identities',
    owner: string,
    name: string,
): string {
    return '/' + nest + '/' + owner + '/invitations/'
        + name;
}

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
): Request {
    return apiRequest({
        method, path, token,
        ...(body !== undefined ? { body } : {}),
        ...(headers !== undefined ? { headers } : {}),
    });
}

async function basis(): Promise<{
    db: MemoryDbAdapter;
    admin: string;
}> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedOrganizationDocument(db, ORG, 'Stark');
    await seedPersonIdentity(db, TONY, {
        name: 'Tony',
        email: 'tony@example.com',
        phone: '',
        bio: '',
    });
    return {
        db,
        admin: await organizationToken(TONY, ORG),
    };
}

async function person(
    db: MemoryDbAdapter,
    email: string,
): Promise<{
    id: string;
    email: string;
    token: string;
}> {
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name: email, email, phone: '', bio: '',
    });
    return {
        id,
        email,
        token: await organizationToken(id, ORG),
    };
}

async function errorOf(
    response: Response,
): Promise<string> {
    const body = await response.json() as { error: string };
    return body.error;
}

async function assertError(
    response: Response,
    status: number,
    error: string,
): Promise<void> {
    assertStrictEquals(response.status, status);
    assertStrictEquals(await errorOf(response), error);
}

async function membershipOf(
    response: Response,
): Promise<MembershipEntity> {
    return await response.json() as MembershipEntity;
}

// A read on the organization nest: the stored membership
// joined with its identity's kind.
async function membershipReadOf(
    response: Response,
): Promise<MembershipReadEntity> {
    return await response.json() as MembershipReadEntity;
}

function expected(
    identity: string,
    state: MembershipEntity['state'],
    at: string,
    type: MembershipEntity['type'] = 'member',
    organization = ORG,
): MembershipEntity {
    const core = {
        id: membershipNameOf(organization, identity),
        organization_id: organization,
        identity_id: identity,
        type,
        at,
    };
    if (state === 'pending') {
        return {
            ...core,
            state,
            expires_at: EXPIRES_AT,
        };
    }
    return { ...core, state };
}

async function invite(
    db: MemoryDbAdapter,
    admin: string,
    email: string,
    at: string,
    organization = ORG,
): Promise<Response> {
    return mailHandler(alwaysSent).handle(db, req(
        'POST',
        '/organizations/' + organization + '/invitations/',
        admin,
        { email, at, expiresAt: EXPIRES_AT },
    ));
}

// The one delivery event an invitation's POST landed.
async function soleDeliveryOf(
    db: MemoryDbAdapter,
    name: string,
): Promise<InvitationDelivery> {
    const events = await deliveryEventsOf(db, name);
    assertStrictEquals(events.length, 1, name);
    return events[0]!;
}

async function putState(
    db: MemoryDbAdapter,
    nest: 'organizations' | 'identities',
    owner: string,
    name: string,
    token: string,
    body: Record<string, unknown>,
): Promise<Response> {
    return handleRequest(db, await invitationLatched(
        db, req(
            'PUT', itemPath(nest, owner, name), token, body,
        ),
    ));
}

async function directSeat(
    db: MemoryDbAdapter,
    admin: string,
    identity: string,
    type: MembershipEntity['type'],
    at: string,
): Promise<Response> {
    const name = membershipNameOf(ORG, identity);
    return handleRequest(db, req(
        'PUT',
        itemPath('organizations', ORG, name),
        admin,
        { state: 'accepted', type, at },
        { 'If-None-Match': '*' },
    ));
}

async function putCount(
    db: MemoryDbAdapter,
    name: string,
): Promise<number> {
    const rows = await db.messagePairs.getDocumentHistory(
        '/invitations/', name,
    );
    return rows.filter((row) => row.method === 'PUT').length;
}

async function seatHead(
    db: MemoryDbAdapter,
    identity: string,
): Promise<{ method: string; type?: string } | null> {
    const head = await db.messagePairs.getHeadPair(
        '/invitations/',
        membershipNameOf(ORG, identity),
    );
    if (head === null) return null;
    const body = bodyOf(head.response);
    if (body['state'] === 'removed') {
        return { method: 'DELETE' };
    }
    if (body['state'] === 'accepted') {
        return {
            method: 'PUT',
            type: String(body['type']),
        };
    }
    return null;
}

Deno.test('a grant from none is 201 pending at the name',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'grant@example.com');
    const at = '2026-04-01T00:00:00.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const response = await invite(
        db, admin, 'grant@example.com', at,
    );
    assertStrictEquals(response.status, 201);
    assertStrictEquals(
        response.headers.get('location'),
        '/organizations/' + ORG + '/invitations/' + name,
    );
    assertEquals(
        await membershipOf(response),
        expected(invitee.id, 'pending', at),
    );
    assertStrictEquals(await putCount(db, name), 1);
    assertEquals(await seatHead(db, invitee.id), null);
});

Deno.test('a grant on a pending head is 200 and stores'
+ ' nothing', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'again@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const firstAt = '2026-04-01T00:00:00.000000Z';
    const first = await invite(
        db, admin, 'again@example.com', firstAt,
    );
    assertStrictEquals(first.status, 201);
    await first.body?.cancel();
    const second = await invite(
        db, admin, 'again@example.com',
        '2026-04-02T00:00:00.000000Z',
    );
    assertStrictEquals(second.status, 200);
    assertEquals(
        await membershipOf(second),
        expected(invitee.id, 'pending', firstAt),
    );
    assertStrictEquals(await putCount(db, name), 1);
});

Deno.test('an admin pending PUT on a membership never'
+ ' written is 404 and stores nothing', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'fresh@example.com');
    const at = '2026-04-01T00:00:00.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const before = (await db.messagePairs.getAll()).length;
    const response = await handleRequest(db, req(
        'PUT',
        itemPath('organizations', ORG, name),
        admin,
        { state: 'pending', type: 'member', at },
        { 'If-None-Match': '*' },
    ));
    await assertError(
        response, 404, 'Not found: invitations/' + name,
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

// No PUT creates a membership. A name never written is
// absent whatever state is asked, under either
// precondition, and whoever it names: the 404 reads no
// identity, so neither the state nor the identity probes.
Deno.test('a PUT on a membership never written is 404'
+ ' and stores nothing', async () => {
    const { db, admin } = await basis();
    const someone = await person(db, 'never@example.com');
    const service = generateIdentifier();
    await seedServiceIdentity(db, service);
    await seedServiceIdentity(db, SYSTEM_MEMBER_ID);
    const identities: readonly {
        readonly label: string;
        readonly id: string;
        readonly type: MembershipEntity['type'];
    }[] = [
        { label: 'a person', id: someone.id, type: 'member' },
        { label: 'a service', id: service, type: 'member' },
        { label: 'a service', id: service, type: 'admin' },
        {
            label: 'the system identity',
            id: SYSTEM_MEMBER_ID,
            type: 'member',
        },
        {
            label: 'an id with no document',
            id: generateIdentifier(),
            type: 'member',
        },
    ];
    const preconditions: readonly Readonly<
        Record<string, string>
    >[] = [
        { 'If-None-Match': '*' },
        { 'If-Match': '"' + generateIdentifier() + '"' },
    ];
    const at = '2026-04-01T00:00:00.000000Z';
    const before = (await db.messagePairs.getAll()).length;
    for (const identity of identities) {
        const name = membershipNameOf(ORG, identity.id);
        for (const state of INVITATION_STATES) {
            const body = state === 'accepted'
                ? { state, type: identity.type, at }
                : { state, at };
            for (const headers of preconditions) {
                const response = await handleRequest(db, req(
                    'PUT',
                    itemPath('organizations', ORG, name),
                    admin, body, headers,
                ));
                assertEquals(
                    {
                        status: response.status,
                        body: await response.json(),
                    },
                    {
                        status: 404,
                        body: {
                            error: 'Not found: invitations/'
                                + name,
                        },
                    },
                    identity.label + ' as ' + identity.type
                        + ', ' + state + ', '
                        + JSON.stringify(headers),
                );
            }
        }
    }
    const bare = await handleRequest(db, req(
        'PUT',
        itemPath(
            'organizations', ORG,
            membershipNameOf(ORG, someone.id),
        ),
        admin,
        { state: 'accepted', type: 'member', at },
    ));
    assertStrictEquals(bare.status, 428);
    await bare.body?.cancel();
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('an admin pending PUT on a pending head is 409'
+ ' and a second grant stays 200', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'still@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const at = '2026-04-01T00:00:00.000000Z';
    const granted = await invite(
        db, admin, 'still@example.com', at,
    );
    assertStrictEquals(granted.status, 201);
    assertEquals(
        await membershipOf(granted),
        expected(invitee.id, 'pending', at),
    );
    const before = (await db.messagePairs.getAll()).length;
    const refused = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'pending',
            type: 'member',
            at: '2026-04-01T00:00:01.000000Z',
        },
    );
    await assertError(
        refused, 409,
        'no transition from pending to pending'
            + ' for the admin',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
    const second = await invite(
        db, admin, 'still@example.com',
        '2026-04-02T00:00:00.000000Z',
    );
    assertStrictEquals(second.status, 200);
    await second.body?.cancel();
});

Deno.test('an admin pending PUT on a declined head'
+ ' is 409 and the head stays declined', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'later@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const declineAt = '2026-04-01T00:00:01.000000Z';
    const granted = await invite(
        db, admin, 'later@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const declined = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'declined',
            at: declineAt,
        },
    );
    assertStrictEquals(declined.status, 200);
    await declined.body?.cancel();
    const refused = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'pending',
            type: 'member',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    await assertError(
        refused, 409,
        'no transition from declined to pending'
            + ' for the admin',
    );
    const head = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, name),
        admin,
    ));
    assertStrictEquals(head.status, 200);
    assertEquals(
        await membershipReadOf(head),
        {
            ...expected(invitee.id, 'declined', declineAt),
            identity_kind: 'person',
            pii: {
                name: '', email: invitee.email, phone: '', bio: '',
            },
        },
    );
});

Deno.test('a grant on an accepted head is 409', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'seated@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'seated@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    assertStrictEquals(granted.status, 201);
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    assertStrictEquals(accepted.status, 200);
    await accepted.body?.cancel();
    const again = await invite(
        db, admin, 'seated@example.com',
        '2026-04-02T00:00:00.000000Z',
    );
    await assertError(
        again, 409,
        'no transition from accepted to pending'
            + ' for the admin',
    );
});

Deno.test('an invitee accept lands the membership and a seat',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'accept@example.com');
    const at = '2026-04-01T00:00:01.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'accept@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    assertStrictEquals(granted.status, 201);
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token,
        acceptBodyOf(at),
    );
    assertStrictEquals(accepted.status, 200);
    assertEquals(
        await membershipOf(accepted),
        expected(invitee.id, 'accepted', at),
    );
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'PUT', type: 'member' },
    );
});

Deno.test('an invitee decline lands declined and no seat',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'decline@example.com');
    const at = '2026-04-01T00:00:01.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'decline@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const declined = await putState(
        db, 'identities', invitee.id, name, invitee.token,
        { state: 'declined', at },
    );
    assertStrictEquals(declined.status, 200);
    assertEquals(
        await membershipOf(declined),
        expected(invitee.id, 'declined', at),
    );
    assertEquals(await seatHead(db, invitee.id), null);
});

Deno.test('an admin revoke lands revoked and no seat',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'revoke@example.com');
    const at = '2026-04-01T00:00:01.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'revoke@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const revoked = await putState(
        db, 'organizations', ORG, name, admin,
        { state: 'revoked', at },
    );
    assertStrictEquals(revoked.status, 200);
    assertEquals(
        await membershipOf(revoked),
        expected(invitee.id, 'revoked', at),
    );
    assertEquals(await seatHead(db, invitee.id), null);
});

Deno.test('an admin removal lands removed and deletes'
+ ' the seat', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'remove@example.com');
    const at = '2026-04-01T00:00:02.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'remove@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const removed = await putState(
        db, 'organizations', ORG, name, admin,
        { state: 'removed', at },
    );
    assertStrictEquals(removed.status, 200);
    assertEquals(
        await membershipOf(removed),
        expected(invitee.id, 'removed', at),
    );
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'DELETE' },
    );
});

Deno.test('an admin retype changes the type and the seat',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'retype@example.com');
    const at = '2026-04-01T00:00:02.000000Z';
    const acceptedAt = '2026-04-01T00:00:01.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'retype@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: acceptedAt,
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const retyped = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'accepted', type: 'admin', at,
        },
    );
    assertStrictEquals(retyped.status, 200);
    assertEquals(
        await membershipOf(retyped),
        expected(invitee.id, 'accepted', acceptedAt, 'admin'),
    );
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'PUT', type: 'admin' },
    );
});

// Accepts an invitation, dated `acceptedAt`; returns the name.
async function seatedAt(
    db: MemoryDbAdapter,
    admin: string,
    email: string,
    acceptedAt: string,
): Promise<string> {
    const invitee = await person(db, email);
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, email, '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token,
        acceptBodyOf(acceptedAt),
    );
    assertStrictEquals(accepted.status, 200);
    await accepted.body?.cancel();
    return name;
}

Deno.test('an organization admin cannot backdate a seat',
async () => {
    const { db, admin } = await basis();
    const accepting = '2026-04-01T00:00:01.000000Z';
    const backdated = '2001-01-01T00:00:00.000000Z';
    const name = await seatedAt(
        db, admin, 'backdate@example.com', accepting,
    );
    const removed = await putState(
        db, 'organizations', ORG, name, admin,
        { state: 'removed', at: backdated },
    );
    assertStrictEquals(removed.status, 200);
    assertStrictEquals(
        (await membershipOf(removed)).at, accepting,
    );
    const seated = await putState(
        db, 'organizations', ORG, name, admin,
        { state: 'accepted', type: 'member', at: backdated },
    );
    assertStrictEquals(seated.status, 200);
    assertStrictEquals(
        (await membershipOf(seated)).at, accepting,
    );
});

Deno.test('a seat dated far ahead can be removed',
async () => {
    const { db, admin } = await basis();
    const ahead = '2099-01-01T00:00:00.000000Z';
    const name = await seatedAt(
        db, admin, 'ahead@example.com', ahead,
    );
    const removed = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'removed',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    assertStrictEquals(removed.status, 200);
    assertStrictEquals((await membershipOf(removed)).at, ahead);
});

Deno.test('the same type, or a missing type, is 409',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'sametype@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'sametype@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const same = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'accepted',
            type: 'member',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    await assertError(
        same, 409,
        'no transition from accepted to accepted'
            + ' for the admin',
    );
    const missing = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'accepted',
            at: '2026-04-01T00:00:03.000000Z',
        },
    );
    await assertError(
        missing, 409,
        'no transition from accepted to accepted'
            + ' for the admin',
    );
    assertStrictEquals(await putCount(db, name), 2);
});

Deno.test('a direct seat is 404 and stores nothing',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'direct@example.com');
    const at = '2026-04-01T00:00:00.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const refused = await directSeat(
        db, admin, invitee.id, 'member', at,
    );
    await assertError(
        refused, 404, 'Not found: invitations/' + name,
    );
    assertStrictEquals(await putCount(db, name), 0);
    assertEquals(await seatHead(db, invitee.id), null);
    await seedSeat(db, ORG, invitee.id, 'member', at);
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'PUT', type: 'member' },
    );
    const starred = await handleRequest(db, req(
        'PUT',
        itemPath('organizations', ORG, name),
        admin,
        {
            state: 'accepted',
            type: 'admin',
            at: '2026-04-02T00:00:00.000000Z',
        },
        { 'If-None-Match': '*' },
    ));
    await assertError(
        starred, 412,
        'Document already exists at /invitations/'
            + name,
    );
    assertStrictEquals(await putCount(db, name), 1);
});

Deno.test('revoked to accepted is 409 and stores nothing',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'back@example.com');
    const at = '2026-04-01T00:00:02.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'back@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const revoked = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'revoked',
            at: '2026-04-01T00:00:01.000000Z',
        },
    );
    await revoked.body?.cancel();
    const before = (await db.messagePairs.getAll()).length;
    const accepted = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'accepted', type: 'member', at,
        },
    );
    await assertError(
        accepted, 409,
        'no transition from revoked to accepted'
            + ' for the admin',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
    assertEquals(await seatHead(db, invitee.id), null);
});

Deno.test('removed to accepted restores the seat',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'restore@example.com');
    const at = '2026-04-01T00:00:03.000000Z';
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'restore@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const removed = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'removed',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    await removed.body?.cancel();
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'DELETE' },
    );
    const restored = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'accepted', type: 'member', at,
        },
    );
    assertStrictEquals(restored.status, 200);
    assertEquals(
        await membershipOf(restored),
        expected(invitee.id, 'accepted', at),
    );
    assertEquals(
        await seatHead(db, invitee.id),
        { method: 'PUT', type: 'member' },
    );
});

Deno.test('an AI or service member is never made an'
    + ' organization admin', async () => {
    const { db, admin } = await basis();
    const kinds = [
        {
            kind: 'ai',
            ai: {
                name: 'Ops Assistant',
                description: 'Triage',
                skill_focus: 'routing',
                model: firstProviderModel().id,
            },
        },
        {
            kind: 'service',
            service: {
                name: 'Nightly import',
                description: 'Loads the ledger export',
            },
        },
    ];
    for (const member of kinds) {
        const id = generateIdentifier();
        const name = membershipNameOf(ORG, id);
        const created = await handleRequest(db, req(
            'POST', '/organizations/' + ORG + '/memberships/',
            admin,
            {
                id,
                ...member,
                membership: {
                    type: 'member',
                    at: '2026-04-01T00:00:00.000000Z',
                },
            },
        ));
        assertStrictEquals(created.status, 201);
        await created.body?.cancel();
        const retyped = await putState(
            db, 'organizations', ORG, name, admin, {
                state: 'accepted',
                type: 'admin',
                at: '2026-04-01T00:00:01.000000Z',
            },
        );
        await assertError(retyped, 409, SERVICE_ADMIN);
        assertEquals(
            await seatHead(db, id),
            { method: 'PUT', type: 'member' },
        );
        const removed = await putState(
            db, 'organizations', ORG, name, admin, {
                state: 'removed',
                at: '2026-04-01T00:00:02.000000Z',
            },
        );
        assertStrictEquals(removed.status, 200);
        await removed.body?.cancel();
        const promoted = await putState(
            db, 'organizations', ORG, name, admin, {
                state: 'accepted',
                type: 'admin',
                at: '2026-04-01T00:00:03.000000Z',
            },
        );
        await assertError(promoted, 409, SERVICE_ADMIN);
        const restored = await putState(
            db, 'organizations', ORG, name, admin, {
                state: 'accepted',
                type: 'member',
                at: '2026-04-01T00:00:04.000000Z',
            },
        );
        assertStrictEquals(restored.status, 200);
        await restored.body?.cancel();
        const seatless = generateIdentifier();
        await seedServiceIdentity(db, seatless);
        const seated = await directSeat(
            db, admin, seatless, 'admin',
            '2026-04-01T00:00:05.000000Z',
        );
        await assertError(
            seated, 404,
            'Not found: invitations/'
                + membershipNameOf(ORG, seatless),
        );
    }
});

Deno.test('re-invite after decline, revoke, or removal'
+ ' lands pending on the same document', async () => {
    const { db, admin } = await basis();
    const cases = [
        'declined', 'revoked', 'removed',
    ] as const;
    for (const state of cases) {
        const invitee = await person(
            db, state + '@example.com',
        );
        const name = membershipNameOf(ORG, invitee.id);
        const granted = await invite(
            db, admin, state + '@example.com',
            '2026-04-01T00:00:00.000000Z',
        );
        await granted.body?.cancel();
        if (state === 'removed') {
            const accepted = await putState(
                db, 'identities', invitee.id, name,
                invitee.token, {
                    state: 'accepted',
                    at: '2026-04-01T00:00:01.000000Z',
                    pii: ACCEPT_PII,
                },
            );
            await accepted.body?.cancel();
        }
        const terminal = state === 'declined'
            ? await putState(
                db, 'identities', invitee.id, name,
                invitee.token, {
                    state: 'declined',
                    at: '2026-04-01T00:00:02.000000Z',
                },
            )
            : await putState(
                db, 'organizations', ORG, name, admin, {
                    state,
                    at: '2026-04-01T00:00:02.000000Z',
                },
            );
        await terminal.body?.cancel();
        const at = '2026-04-02T00:00:00.000000Z';
        const again = await invite(
            db, admin, state + '@example.com', at,
        );
        assertStrictEquals(again.status, 201);
        assertEquals(
            await membershipOf(again),
            expected(invitee.id, 'pending', at),
        );
        assertStrictEquals(
            await putCount(db, name),
            state === 'removed' ? 4 : 3,
        );
    }
});

Deno.test('a replay latched on the pending head is 412',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'stale@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'stale@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const path = itemPath('identities', invitee.id, name);
    const body = {
        state: 'accepted',
        at: '2026-04-01T00:00:01.000000Z',
        pii: ACCEPT_PII,
    };
    const firstLatch = await invitationLatched(
        db, req('PUT', path, invitee.token, body),
    );
    const replay = await invitationLatched(
        db, req('PUT', path, invitee.token, body),
    );
    const first = await handleRequest(db, firstLatch);
    assertStrictEquals(first.status, 200);
    await first.body?.cancel();
    const second = await handleRequest(db, replay);
    await assertError(
        second, 412,
        'If-Match does not match the current'
            + ' document at /invitations/' + name,
    );
    assertStrictEquals(await putCount(db, name), 2);
});

Deno.test('a repeated accept on the current head is 409',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'repeat@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'repeat@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const again = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:02.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await assertError(
        again, 409,
        'no transition from accepted to accepted'
            + ' for the invitee',
    );
});

Deno.test('an invitee asking for revoked is 409',
async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'nope@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'nope@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const refused = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'revoked',
            at: '2026-04-01T00:00:01.000000Z',
        },
    );
    await assertError(
        refused, 409,
        'no transition from pending to revoked'
            + ' for the invitee',
    );
});

Deno.test('only the invitee may accept', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'self@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, 'self@example.com',
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const refused = await putState(
        db, 'identities', invitee.id, name, admin, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    const path = '/identities/' + invitee.id
        + '/invitations/' + name;
    await assertError(
        refused, 403,
        'forbidden: PUT ' + path
            + ' names an identity outside this'
            + ' organization',
    );
});

Deno.test('a foreign organization half is 403 on every'
+ ' verb, and POST or DELETE of one\'s own name is 405',
async () => {
    const { db, admin } = await basis();
    const foreign = membershipNameOf(
        generateIdentifier(), TONY,
    );
    const own = membershipNameOf(ORG, TONY);
    const foreignError = 'forbidden: invitations/'
        + foreign
        + ' belongs to a different organization';
    for (const method of ['GET', 'PUT', 'POST', 'DELETE']) {
        const response = await handleRequest(db, req(
            method,
            itemPath('organizations', ORG, foreign),
            admin,
            method === 'PUT' || method === 'POST'
                ? { state: 'pending' }
                : undefined,
        ));
        await assertError(response, 403, foreignError);
    }
    for (const method of ['POST', 'DELETE']) {
        const path = itemPath('organizations', ORG, own);
        const response = await handleRequest(db, req(
            method, path, admin,
            method === 'POST' ? { email: 'x' } : undefined,
        ));
        await assertError(
            response, 405,
            'Method ' + method + ' not allowed on ' + path,
        );
    }
});

Deno.test('a foreign identity half is 404', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'half@example.com');
    const foreign = membershipNameOf(
        ORG, generateIdentifier(),
    );
    const paths = [
        itemPath('identities', invitee.id, foreign),
        itemPath('identities', invitee.id, foreign)
            + '/versions/',
        itemPath('identities', invitee.id, foreign)
            + '/versions/' + generateIdentifier(),
    ];
    for (const path of paths) {
        const response = await handleRequest(
            db, req('GET', path, admin),
        );
        await assertError(
            response, 404, 'Not found: ' + path,
        );
    }
    const put = await handleRequest(db, req(
        'PUT',
        itemPath('identities', invitee.id, foreign),
        admin,
        acceptBodyOf('2026-04-01T00:00:00.000000Z'),
    ));
    await assertError(
        put, 404,
        'Not found: '
            + itemPath('identities', invitee.id, foreign),
    );
});

Deno.test('a malformed membership-id is 400', async () => {
    const { db, admin } = await basis();
    const bad = generateIdentifier();
    const paths = [
        itemPath('organizations', ORG, bad),
        itemPath('identities', TONY, bad),
    ];
    for (const path of paths) {
        const response = await handleRequest(
            db, req('GET', path, admin),
        );
        await assertError(response, 400, MALFORMED);
    }
});

Deno.test('removing or demoting the last accepted admin'
+ ' is 409, and removing another member deletes the seat',
async () => {
    const { db, admin } = await basis();
    const other = await person(db, 'other@example.com');
    const tonyAt = '2026-04-01T00:00:00.000000Z';
    const otherAt = '2026-04-01T00:00:01.000000Z';
    await seedSeat(db, ORG, TONY, 'admin', tonyAt);
    await seedSeat(db, ORG, other.id, 'member', otherAt);
    const tonyName = membershipNameOf(ORG, TONY);
    const otherName = membershipNameOf(ORG, other.id);
    const removed = await putState(
        db, 'organizations', ORG, otherName, admin, {
            state: 'removed',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    assertStrictEquals(removed.status, 200);
    await removed.body?.cancel();
    assertEquals(
        await seatHead(db, other.id),
        { method: 'DELETE' },
    );
    const tonyRemoved = await putState(
        db, 'organizations', ORG, tonyName, admin, {
            state: 'removed',
            at: '2026-04-01T00:00:03.000000Z',
        },
    );
    await assertError(tonyRemoved, 409, LAST_ADMIN);
    const demoted = await putState(
        db, 'organizations', ORG, tonyName, admin, {
            state: 'accepted',
            type: 'member',
            at: '2026-04-01T00:00:04.000000Z',
        },
    );
    await assertError(demoted, 409, LAST_ADMIN);
    assertEquals(
        await seatHead(db, TONY),
        { method: 'PUT', type: 'admin' },
    );
});

async function statesOf(
    response: Response,
): Promise<string[]> {
    const bodies = await partBodiesOf<MembershipEntity>(
        response,
    );
    return bodies.map((body) => body.state);
}

Deno.test('views filter by nest and state, an empty view'
+ ' is 204, and parts follow (response_at, id)',
async () => {
    const { db, admin } = await basis();
    const otherOrganization = generateIdentifier();
    await seedOrganizationDocument(db, otherOrganization, 'Other');
    const otherAdmin = await organizationToken(
        TONY, otherOrganization,
    );
    const empty = await handleRequest(db, req(
        'GET',
        '/organizations/' + otherOrganization + '/invitations/',
        otherAdmin,
    ));
    assertStrictEquals(empty.status, 204);
    assertEquals(await partsOf(empty), []);
    const lonely = generateIdentifier();
    const lonelyPath = '/identities/' + lonely
        + '/invitations/';
    const lonelyView = await handleRequest(db, req(
        'GET', lonelyPath, admin,
    ));
    assertStrictEquals(lonelyView.status, 403);
    assertEquals(await lonelyView.json(), {
        error: 'forbidden: GET ' + lonelyPath
            + ' names an identity outside this'
            + ' organization',
    });

    const pending = await person(db, 'view-p@example.com');
    const accepted = await person(db, 'view-a@example.com');
    const declined = await person(db, 'view-d@example.com');
    const revoked = await person(db, 'view-v@example.com');
    const removed = await person(db, 'view-r@example.com');
    const people = [
        pending, accepted, declined, revoked, removed,
    ];
    for (const invitee of people) {
        const granted = await invite(
            db, admin, invitee.email,
            '2026-04-01T00:00:00.000000Z',
        );
        assertStrictEquals(granted.status, 201);
        await granted.body?.cancel();
    }
    const move = async (
        invitee: { id: string; token: string },
        state: 'accepted' | 'declined',
    ): Promise<void> => {
        const moved = await putState(
            db, 'identities', invitee.id,
            membershipNameOf(ORG, invitee.id),
            invitee.token, state === 'accepted'
                ? acceptBodyOf('2026-04-01T00:00:01.000000Z')
                : { state, at: '2026-04-01T00:00:01.000000Z' },
        );
        assertStrictEquals(moved.status, 200);
        await moved.body?.cancel();
    };
    await move(accepted, 'accepted');
    await move(declined, 'declined');
    await move(removed, 'accepted');
    const revoke = await putState(
        db, 'organizations', ORG,
        membershipNameOf(ORG, revoked.id), admin, {
            state: 'revoked',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    assertStrictEquals(revoke.status, 200);
    await revoke.body?.cancel();
    const removal = await putState(
        db, 'organizations', ORG,
        membershipNameOf(ORG, removed.id), admin, {
            state: 'removed',
            at: '2026-04-01T00:00:03.000000Z',
        },
    );
    assertStrictEquals(removal.status, 200);
    await removal.body?.cancel();

    const invitations = '/organizations/' + ORG
        + '/invitations/';
    const memberships = '/organizations/' + ORG
        + '/memberships/';
    const pendingView = await handleRequest(db, req(
        'GET', invitations, admin,
    ));
    assertStrictEquals(pendingView.status, 200);
    const pendingParts = await partsOf<MembershipEntity>(
        pendingView,
    );
    await assertPartsAreHeads(
        db, pendingParts,
        await membershipJoinReader(db, pendingParts),
    );
    assertEquals(
        pendingParts.map(
            (part) => part.body().toValue().state,
        ),
        ['pending'],
    );
    const acceptedDefault = await handleRequest(db, req(
        'GET', memberships, admin,
    ));
    assertStrictEquals(acceptedDefault.status, 200);
    const acceptedParts = await partsOf<MembershipEntity>(
        acceptedDefault,
    );
    await assertPartsAreHeads(
        db, acceptedParts,
        await membershipJoinReader(db, acceptedParts),
    );
    assertEquals(
        acceptedParts.map(
            (part) => part.body().toValue().state,
        ),
        ['accepted'],
    );
    for (const state of ['declined', 'revoked'] as const) {
        const filtered = await handleRequest(db, req(
            'GET', invitations + '?state=' + state,
            admin,
        ));
        assertStrictEquals(filtered.status, 200);
        assertEquals(await statesOf(filtered), [state]);
    }
    for (const state of ['accepted', 'removed'] as const) {
        const filtered = await handleRequest(db, req(
            'GET', memberships + '?state=' + state,
            admin,
        ));
        assertStrictEquals(filtered.status, 200);
        assertEquals(await statesOf(filtered), [state]);
    }
    await assertError(
        await handleRequest(db, req(
            'GET', invitations + '?state=accepted',
            admin,
        )),
        400,
        'state must be one of pending, declined,'
            + ' revoked',
    );
    await assertError(
        await handleRequest(db, req(
            'GET', memberships + '?state=pending', admin,
        )),
        400,
        'state must be one of accepted, removed',
    );

    const elsewhere = await invite(
        db, otherAdmin, pending.email,
        '2026-04-02T00:00:00.000000Z', otherOrganization,
    );
    assertStrictEquals(elsewhere.status, 201);
    await elsewhere.body?.cancel();
    const starkOnly = await partBodiesOf<MembershipEntity>(
        await handleRequest(db, req(
            'GET',
            '/organizations/' + ORG + '/invitations/',
            admin,
        )),
    );
    assert(
        starkOnly.every(
            (body) => body.organization_id === ORG,
        ),
    );
    const otherOnly = await partBodiesOf<MembershipEntity>(
        await handleRequest(db, req(
            'GET',
            '/organizations/' + otherOrganization + '/invitations/',
            otherAdmin,
        )),
    );
    assertStrictEquals(otherOnly.length, 1);
    assertStrictEquals(
        otherOnly[0]!.organization_id, otherOrganization,
    );
    const own = await partBodiesOf<MembershipEntity>(
        await handleRequest(db, req(
            'GET',
            '/identities/' + pending.id + '/invitations/',
            pending.token,
        )),
    );
    assertEquals(
        own.map((body) => body.organization_id).sort(),
        [ORG, otherOrganization].sort(),
    );
    const notOwnPath = '/identities/' + pending.id
        + '/invitations/';
    const notOwn = await handleRequest(db, req(
        'GET', notOwnPath, accepted.token,
    ));
    await assertError(
        notOwn, 403,
        'forbidden: GET ' + notOwnPath
            + ' names an identity outside this'
            + ' organization',
    );
});

Deno.test('a bad view query is 400 for a reader of'
    + ' that view', async () => {
    const { db, admin } = await basis();
    const member = await person(db, 'member@example.com');
    const alphabet = 'state must be one of pending,'
        + ' accepted, declined, revoked, removed';
    const invitations = '/organizations/' + ORG
        + '/invitations/';
    const memberships = '/organizations/' + ORG
        + '/memberships/';
    await assertError(
        await handleRequest(db, req(
            'GET', invitations + '?state=nope', admin,
        )),
        400, alphabet,
    );
    await assertError(
        await handleRequest(db, req(
            'GET', memberships + '?state=nope',
            member.token,
        )),
        400, alphabet,
    );
    await assertError(
        await handleRequest(db, req(
            'GET', invitations + '?state=nope',
            member.token,
        )),
        403,
        'forbidden: GET ' + invitations
            + ' requires a role this principal lacks',
    );
    await assertError(
        await handleRequest(db, req(
            'GET',
            invitations + '?state=pending&extra=1',
            admin,
        )),
        400,
        'a view takes one ?state= and nothing else',
    );
});

Deno.test('a member reads accepted and removed, and a'
+ ' pending item is 404', async () => {
    const { db, admin } = await basis();
    const member = await person(db, 'reader@example.com');
    const pending = await person(db, 'hidden@example.com');
    await seedSeat(
        db, ORG, member.id, 'member',
        '2026-04-01T00:00:00.000000Z',
    );
    const granted = await invite(
        db, admin, pending.email,
        '2026-04-01T00:00:01.000000Z',
    );
    assertStrictEquals(granted.status, 201);
    await granted.body?.cancel();
    const gone = await person(db, 'gone@example.com');
    await seedSeat(
        db, ORG, gone.id, 'member',
        '2026-04-01T00:00:02.000000Z',
    );
    const removed = await putState(
        db, 'organizations', ORG,
        membershipNameOf(ORG, gone.id), admin, {
            state: 'removed',
            at: '2026-04-01T00:00:03.000000Z',
        },
    );
    assertStrictEquals(removed.status, 200);
    await removed.body?.cancel();

    const invitations = '/organizations/' + ORG
        + '/invitations/';
    const memberships = '/organizations/' + ORG
        + '/memberships/';
    const denied = 'forbidden: GET ' + invitations
        + ' requires a role this principal lacks';
    for (const search of [
        '', '?state=pending', '?state=declined',
        '?state=revoked', '?state=accepted',
        '?state=removed',
    ]) {
        const refused = await handleRequest(db, req(
            'GET', invitations + search, member.token,
        ));
        await assertError(refused, 403, denied);
    }
    const acceptedView = await handleRequest(db, req(
        'GET', memberships + '?state=accepted',
        member.token,
    ));
    assertStrictEquals(acceptedView.status, 200);
    assertEquals(
        await statesOf(acceptedView), ['accepted'],
    );
    const removedView = await handleRequest(db, req(
        'GET', memberships + '?state=removed',
        member.token,
    ));
    assertStrictEquals(removedView.status, 200);
    assertEquals(
        await statesOf(removedView), ['removed'],
    );
    const pendingName = membershipNameOf(ORG, pending.id);
    const pendingItem = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, pendingName),
        member.token,
    ));
    await assertError(
        pendingItem, 404,
        'Not found: invitations/' + pendingName,
    );
    const pendingVersions = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, pendingName)
            + '/versions/',
        member.token,
    ));
    await assertError(
        pendingVersions, 404,
        'Not found: invitations/' + pendingName,
    );
    const adminItem = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, pendingName),
        admin,
    ));
    assertStrictEquals(adminItem.status, 200);
    assertEquals(
        await membershipReadOf(adminItem),
        {
            ...expected(
                pending.id, 'pending',
                '2026-04-01T00:00:01.000000Z',
            ),
            identity_kind: 'person',
            latest_delivery: await soleDeliveryOf(db, pendingName),
            pii: {
                name: '', email: pending.email, phone: '', bio: '',
            },
        },
    );
});

Deno.test('re-invite after decline is one pending document'
+ ' in both views', async () => {
    const { db, admin } = await basis();
    const invitee = await person(db, 'return@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, invitee.email,
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const declined = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'declined',
            at: '2026-04-01T00:00:01.000000Z',
        },
    );
    await declined.body?.cancel();
    const at = '2026-04-02T00:00:00.000000Z';
    const again = await invite(db, admin, invitee.email, at);
    assertStrictEquals(again.status, 201);
    // One delivery an invitation; the view joins the latest
    // by (response_at, id).
    const delivered = await deliveryEventsOf(db, name);
    assertStrictEquals(delivered.length, 2);
    const latest = delivered.at(-1);
    assert(latest !== undefined);
    assertEquals(
        await membershipOf(again),
        expected(invitee.id, 'pending', at),
    );
    assertStrictEquals(await putCount(db, name), 3);
    const organizationView = await partBodiesOf<
        MembershipReadEntity
    >(
        await handleRequest(db, req(
            'GET',
            '/organizations/' + ORG
                + '/invitations/?state=pending',
            admin,
        )),
    );
    assertEquals(organizationView, [
        {
            ...expected(invitee.id, 'pending', at),
            identity_kind: 'person',
            latest_delivery: latest,
            pii: {
                name: '', email: invitee.email, phone: '', bio: '',
            },
        },
    ]);
    const identityView = await partBodiesOf<
        MembershipEntity
    >(await handleRequest(db, req(
        'GET',
        '/identities/' + invitee.id + '/invitations/',
        invitee.token,
    )));
    assertEquals(identityView, [
        expected(invitee.id, 'pending', at),
    ]);
});

Deno.test('version routes 404 a name never written and a'
+ ' foreign tag, and parts equal the history, oldest'
+ ' first', async () => {
    const { db, admin } = await basis();
    const missing = membershipNameOf(
        ORG, generateIdentifier(),
    );
    const absent = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, missing)
            + '/versions/',
        admin,
    ));
    await assertError(
        absent, 404, 'Not found: invitations/' + missing,
    );
    const invitee = await person(db, 'versions@example.com');
    const name = membershipNameOf(ORG, invitee.id);
    const granted = await invite(
        db, admin, invitee.email,
        '2026-04-01T00:00:00.000000Z',
    );
    await granted.body?.cancel();
    const accepted = await putState(
        db, 'identities', invitee.id, name, invitee.token, {
            state: 'accepted',
            at: '2026-04-01T00:00:01.000000Z',
            pii: ACCEPT_PII,
        },
    );
    await accepted.body?.cancel();
    const removed = await putState(
        db, 'organizations', ORG, name, admin, {
            state: 'removed',
            at: '2026-04-01T00:00:02.000000Z',
        },
    );
    await removed.body?.cancel();
    const tag = generateIdentifier();
    const foreign = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, name)
            + '/versions/' + tag,
        admin,
    ));
    await assertError(
        foreign, 404, 'Not found: invitations/' + tag,
    );
    const versions = await handleRequest(db, req(
        'GET',
        itemPath('organizations', ORG, name) + '/versions/',
        admin,
    ));
    assertStrictEquals(versions.status, 200);
    const parts = await partsOf<MembershipEntity>(versions);
    const history = await db.messagePairs
        .getDocumentHistory('/invitations/', name);
    const puts = history.filter(
        (row) => row.method === 'PUT',
    );
    assertStrictEquals(parts.length, puts.length);
    for (let index = 0; index < puts.length; index++) {
        assertEquals(
            parts[index]!.body().toValue(),
            bodyOf(
                puts[index]!.response,
            ) as unknown as MembershipEntity,
        );
    }
    assertEquals(
        parts.map((part) => part.body().toValue().state),
        ['pending', 'accepted', 'removed'],
    );
    const acceptedView = await partBodiesOf<
        MembershipEntity
    >(await handleRequest(db, req(
        'GET',
        '/organizations/' + ORG
            + '/memberships/?state=accepted',
        admin,
    )));
    assert(
        acceptedView.every((body) => body.id !== name),
    );
});
