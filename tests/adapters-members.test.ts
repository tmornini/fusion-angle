import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import type { MemoryDbAdapter } from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { apiRequest } from './http-fixtures.ts';
import { adminContext } from './context-fixtures.ts';
import { seedServiceIdentity } from './identity-fixtures.ts';
import { recordedContext } from './in-page-facade.ts';
import { organizationToken } from './token-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';
import { deriveIdentityPii } from
    '../api/derive-identity-spine.ts';
import {
    buildHumanMemberMap,
    featuredHumanMembers,
    getAdminSeatIds,
    getHumanMember,
    getHumanMemberProfile,
    getHumanMembers,
    postHumanMemberCreation,
    postMembershipRemoval,
    putHumanMember,
    type HumanMemberDraft,
} from '../client/members.ts';
import {
    getAIMember,
    getAIMemberEntity,
} from '../client/ai-members.ts';
import {
    getServiceMember,
    getServiceMemberEntity,
} from '../client/service-members.ts';
import { getMembers } from '../client/members-union.ts';
import { deleteIdentityPii } from '../client/identities.ts';
import {
    getOrganizationSeats,
    getOrganizationStats,
} from '../client/admin.ts';
import {
    isHumanMember,
    nowUtc,
    type HumanMember,
    type MembershipEntity,
    type MembershipReadEntity,
} from '../shared/types.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    HTTP_CONFLICT,
    HTTP_NOT_FOUND,
    RequestError,
} from '../shared/http-errors.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    firstProviderModel,
    seedCurrentMember,
    seedHumanMember,
} from './member-fixtures.ts';

function buildHumanMember(
    name: string,
): HumanMemberDraft {
    return {
        name,
        email:
            `${name}@example.com`.toLowerCase(),
        title: 'Engineer',
        department: 'Product',
        strengths: [],
        team_dimensions: {},
        phone: '',
        bio: '',
    };
}

const ALICE = 'xdaJyuuPyHfffCGLhqDrOQ';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';

function membershipResource(identityId: string): string {
    return 'organizations/' + STARK + '/invitations/'
        + membershipNameOf(STARK, identityId);
}

Deno.test(
    'postHumanMemberCreation persists identity'
    + ' PII and an accepted membership',
    async () => {
        const { db } = await adminContext();
        await seedCurrentMember(db);
        const { ctx, sent } = recordedContext(
            db, await organizationToken(),
        );

        await postHumanMemberCreation(
            ctx, ALICE, buildHumanMember('Alice'),
        );

        // Phase Final Task 2: members/human_members ROW
        // halves stripped — parent via message-plane GET.
        const row = (await ctx.GET<{
            id: string; kind: string; title: string;
        }>('identities/' + ALICE)).body().toValue();
        assertStrictEquals(row.kind, 'person');
        assertStrictEquals(row.title, 'Engineer');
        const pii = await deriveIdentityPii(db, ALICE);
        assertStrictEquals(pii.name, 'Alice');
        const membership = (await ctx.GET<MembershipEntity>(
            membershipResource(ALICE),
        )).body().toValue();
        assertStrictEquals(membership.identity_id, ALICE);
        assertStrictEquals(membership.state, 'accepted');
        assertStrictEquals(membership.type, 'member');
        const writes = sent.filter((request) =>
            request.method !== 'GET'
        );
        assertStrictEquals(writes.length, 1);
        const wrote = writes[0]!;
        assertStrictEquals(wrote.method, 'POST');
        assertStrictEquals(
            wrote.path,
            '/api/organizations/' + STARK
                + '/memberships/',
        );
        assertStrictEquals(wrote.ifMatch, null);
        assertStrictEquals(wrote.ifNoneMatch, null);
        assertEquals(JSON.parse(wrote.body ?? 'null'), {
            id: ALICE,
            kind: 'human',
            membership: {
                type: 'member',
                at: membership.at,
            },
            identity: {
                title: 'Engineer',
                department: 'Product',
                strengths: [],
                team_dimensions: {},
            },
            pii: {
                name: 'Alice',
                email: 'alice@example.com',
                phone: '',
                bio: '',
            },
        });
    },
);

Deno.test(
    'postHumanMemberCreation run twice leaves one'
    + ' accepted membership',
    async () => {
        const { db, ctx } = await adminContext();
        await seedCurrentMember(db);
        const draft = buildHumanMember('Alice');
        await postHumanMemberCreation(ctx, ALICE, draft);
        const err = await assertRejects(
            () => postHumanMemberCreation(
                ctx, ALICE, draft,
            ),
            RequestError,
        );
        assertStrictEquals(err.status, HTTP_CONFLICT);
        const accepted = await ctx.GETCollection<
            MembershipEntity
        >(
            'organizations/' + STARK
                + '/memberships/?state=accepted',
        );
        const mine = accepted.filter((part) =>
            part.body().toValue().identity_id === ALICE
        );
        assertStrictEquals(mine.length, 1);
        assertStrictEquals(
            mine[0]!.body().toValue().state, 'accepted',
        );
        assertStrictEquals(
            mine[0]!.body().toValue().type, 'member',
        );
    },
);

Deno.test(
    'postHumanMemberCreation of a removed id is 409',
    async () => {
        const { db, ctx } = await adminContext();
        await seedCurrentMember(db);
        const id = generateIdentifier();
        const draft = buildHumanMember('Returning');
        await postHumanMemberCreation(ctx, id, draft);
        const member = await getHumanMember(ctx, id);
        assert(member !== null);
        await postMembershipRemoval(ctx, member);
        const removed = await ctx.GET<MembershipEntity>(
            membershipResource(id),
        );
        assertStrictEquals(
            removed.body().toValue().state, 'removed',
        );
        const err = await assertRejects(
            () => postHumanMemberCreation(
                ctx, id, draft,
            ),
            RequestError,
        );
        assertStrictEquals(err.status, HTTP_CONFLICT);
        const after = await ctx.GET<MembershipEntity>(
            membershipResource(id),
        );
        assertStrictEquals(
            after.body().toValue().state, 'removed',
        );
        assertStrictEquals(
            after.body().toValue().type, 'member',
        );
    },
);

Deno.test(
    'putHumanMember updates the identity profile',
    async () => {
        const { db, ctx } = await adminContext();
        await seedCurrentMember(db);
        await seedHumanMember(db, 'xdaJyuuPyHfffCGLhqDrOQ', 'Original Name');
        const { read } = await getHumanMemberProfile(
            ctx, 'xdaJyuuPyHfffCGLhqDrOQ',
        );
        await putHumanMember(
            ctx, 'xdaJyuuPyHfffCGLhqDrOQ', {
                held: read,
                body: {
                    title: 'Lead',
                    department: 'Product',
                    strengths: [],
                    team_dimensions: {},
                },
            },
        );
        const after = (await ctx.GET<{
            id: string; title: string;
        }>('identities/xdaJyuuPyHfffCGLhqDrOQ')).body().toValue();
        assertStrictEquals(after.title, 'Lead');
    },
);

Deno.test('featuredHumanMembers keeps only members with a dept',
() => {
    const mk = (present: boolean) =>
        ({ department: () => present
            ? { present: true, label: 'Eng' }
            : { present: false } }) as
            unknown as HumanMember;
    const result = featuredHumanMembers([
        mk(true), mk(false), mk(true),
    ]);
    assertStrictEquals(result.length, 2);
});

Deno.test('featuredHumanMembers caps the list at six', () => {
    const mk = () =>
        ({ department: () =>
            ({ present: true, label: 'Eng' }) }) as
            unknown as HumanMember;
    const ten = Array.from({ length: 10 }, mk);
    assertStrictEquals(featuredHumanMembers(ten).length, 6);
});

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

Deno.test('an admin cannot store a membership-less'
    + ' identity document',
async () => {
    const { db, ctx } = await adminContext();
    const id = generateIdentifier();
    const before = (await db.messagePairs.getAll()).length;
    const err = await assertRejects(
        () => ctx.PUT('identities/' + id, { kind: 'person' }),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside('PUT', '/identities/' + id) + ' ()',
    );
    const read = await assertRejects(
        () => getHumanMemberProfile(ctx, id),
        RequestError,
    );
    assertStrictEquals(read.status, 403);
    assertStrictEquals(
        read.message,
        outside('GET', '/identities/' + id) + ' ()',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('a full identity document reads 1:1', async () => {
    const { db, ctx } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Whole Profile');
    assertEquals(
        (await getHumanMemberProfile(ctx, id)).profile,
        {
            present: true,
            title: 'product_manager',
            department: 'Product',
            strengths: [],
            team_dimensions: {},
        },
    );
});

Deno.test(
    'postMembershipRemoval removes the membership',
    async () => {
        const { db, ctx } = await adminContext();
        const id = generateIdentifier();
        await seedHumanMember(db, id, 'Leaving Member');
        const member = await getHumanMember(ctx, id);
        assert(member !== null);
        await postMembershipRemoval(ctx, member);
        const read = await ctx.GET<MembershipEntity>(
            membershipResource(id),
        );
        assertStrictEquals(
            read.body().toValue().state, 'removed',
        );
    },
);

Deno.test(
    'a membership removal latches the held membership',
    async () => {
        const { db } = await adminContext();
        const { ctx, sent } = recordedContext(
            db, await organizationToken(),
        );
        const id = generateIdentifier();
        await seedHumanMember(db, id, 'Leaving Member');
        const member = await getHumanMember(ctx, id);
        assert(member !== null);
        sent.length = 0;
        await postMembershipRemoval(ctx, member);
        assertEquals(
            sent.map((r) => [r.method, r.ifMatch]), [
                [
                    'PUT',
                    member.membership.query('header.etag')
                        .toText(),
                ],
            ],
        );
    },
);

const MEMBER_DETAIL = {
    title: 'Lead',
    department: 'Product',
    strengths: [],
    team_dimensions: {},
};

// The address is frozen, so a save keeps the one it read.
const MEMBER_PII = {
    name: 'Saved Member',
    phone: '',
    bio: '',
};

Deno.test('a member save latches its identity read and its'
    + ' held PII', async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    const pii = member.pii();
    assert(!pii.deleted);
    const { read } = await getHumanMemberProfile(ctx, id);
    sent.length = 0;
    await putHumanMember(
        ctx, id,
        { held: read, body: MEMBER_DETAIL },
        { current: pii, body: MEMBER_PII },
    );
    assertEquals(sent.map((r) => [r.method, r.ifMatch]), [
        ['PUT', read.query('header.etag').toText()],
        ['PUT', pii.message.query('header.etag').toText()],
    ]);
});

function sentPiiOf(
    sent: readonly { path: string; body: string | null }[],
    id: string,
): unknown {
    const put = sent.find(
        (r) => r.path.endsWith('/identities/' + id + '/pii'),
    );
    assert(put !== undefined && put.body !== null);
    return JSON.parse(put.body);
}

Deno.test('a member save sends back the address it read',
async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    const pii = member.pii();
    assert(!pii.deleted);
    const { read } = await getHumanMemberProfile(ctx, id);
    sent.length = 0;
    await putHumanMember(
        ctx, id,
        { held: read, body: MEMBER_DETAIL },
        { current: pii, body: MEMBER_PII },
    );
    assertEquals(
        sentPiiOf(sent, id), { ...MEMBER_PII, email: pii.email },
    );
    const stored = await deriveIdentityPii(db, id);
    assertStrictEquals(stored.email, pii.email);
    assertStrictEquals(stored.name, MEMBER_PII.name);
});

Deno.test('a member save over removed PII sends no address',
async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const held = await getHumanMember(ctx, id);
    assert(held !== null);
    await deleteIdentityPii(ctx, id, held.pii());
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    const pii = member.pii();
    assert(pii.deleted);
    const { read } = await getHumanMemberProfile(ctx, id);
    sent.length = 0;
    await putHumanMember(
        ctx, id,
        { held: read, body: MEMBER_DETAIL },
        { current: pii, body: MEMBER_PII },
    );
    assertEquals(
        sentPiiOf(sent, id), { ...MEMBER_PII, email: '' },
    );
    const stored = await deriveIdentityPii(db, id);
    assertStrictEquals(stored.email, '');
    assertStrictEquals(stored.name, MEMBER_PII.name);
});

Deno.test('a member save cannot open a membership-less'
    + ' identity',
async () => {
    const { db } = await adminContext();
    const { ctx } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    const before = (await db.messagePairs.getAll()).length;
    const err = await assertRejects(
        () => ctx.PUT('identities/' + id, { kind: 'person' }),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside('PUT', '/identities/' + id) + ' ()',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('getAdminSeatIds lists the admin seats only',
async () => {
    const { db, ctx } = await adminContext();
    const member = generateIdentifier();
    await seedHumanMember(db, member, 'Plain Member');
    assertEquals(
        await getAdminSeatIds(ctx),
        ['XXZruirZyAOoRpNxaDnpSA'],
    );
});

Deno.test('buildHumanMemberMap takes the seats in grant order',
() => {
    const later = generateIdentifier();
    const earlier = generateIdentifier();
    const organization = 'AjdvjuECVZEgZoFajaIEkg';
    const membership = (identity: string, at: string) =>
        responseMessage<MembershipEntity>({
            id: membershipNameOf(organization, identity),
            organization_id: organization,
            identity_id: identity,
            type: 'member',
            state: 'accepted',
            at,
        });
    const map = buildHumanMemberMap([
        membership(later, '2026-01-02T00:00:00.000000Z'),
        membership(earlier, '2026-01-01T00:00:00.000000Z'),
    ]);
    assertEquals([...map.keys()], [earlier, later]);
});

Deno.test(
    'getHumanMember reads a removed member as absent',
    async () => {
        const { db, ctx } = await adminContext();
        const id = generateIdentifier();
        await seedHumanMember(db, id, 'Leaving Member');
        const member = await getHumanMember(ctx, id);
        assert(member !== null);
        await postMembershipRemoval(ctx, member);
        assertStrictEquals(
            await getHumanMember(ctx, id), null,
        );
    },
);

async function postMember(
    db: MemoryDbAdapter,
    body: Record<string, unknown>,
): Promise<void> {
    const response = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/memberships/',
        token: await organizationToken(),
        body,
    }));
    assertStrictEquals(response.status, 201);
    await response.body?.cancel();
}

Deno.test('getHumanMembers lists no AI or service member',
async () => {
    const { db, ctx } = await adminContext();
    await postMember(db, {
        id: generateIdentifier(),
        kind: 'ai',
        membership: { type: 'member', at: nowUtc() },
        ai: {
            name: 'Ops Assistant',
            description: 'Triage',
            skill_focus: 'routing',
            model: firstProviderModel().id,
        },
    });
    await postMember(db, {
        id: generateIdentifier(),
        kind: 'service',
        membership: { type: 'member', at: nowUtc() },
        service: {
            name: 'Nightly import',
            description: 'Loads the ledger export',
        },
    });
    assertEquals(
        (await getHumanMembers(ctx)).map((m) => m.idForLink()),
        ['XXZruirZyAOoRpNxaDnpSA'],
    );
});

Deno.test('getHumanMember reads an AI or service member as'
    + ' absent',
async () => {
    const { db, ctx } = await adminContext();
    const aiId = generateIdentifier();
    const serviceId = generateIdentifier();
    await postMember(db, {
        id: aiId,
        kind: 'ai',
        membership: { type: 'member', at: nowUtc() },
        ai: {
            name: 'Ops Assistant',
            description: 'Triage',
            skill_focus: 'routing',
            model: firstProviderModel().id,
        },
    });
    await postMember(db, {
        id: serviceId,
        kind: 'service',
        membership: { type: 'member', at: nowUtc() },
        service: {
            name: 'Nightly import',
            description: 'Loads the ledger export',
        },
    });
    assertStrictEquals(await getHumanMember(ctx, aiId), null);
    assertStrictEquals(
        await getHumanMember(ctx, serviceId), null,
    );
});

// Removal ends the seat and nothing else: the member's
// document stays, and so does its identity, which the
// membership read still joins by kind.
Deno.test(
    'postMembershipRemoval removes an AI or service member',
    async () => {
        const { db, ctx } = await adminContext();
        const aiId = generateIdentifier();
        const serviceId = generateIdentifier();
        await postMember(db, {
            id: aiId,
            kind: 'ai',
            membership: { type: 'member', at: nowUtc() },
            ai: {
                name: 'Ops Assistant',
                description: 'Triage',
                skill_focus: 'routing',
                model: firstProviderModel().id,
            },
        });
        await postMember(db, {
            id: serviceId,
            kind: 'service',
            membership: { type: 'member', at: nowUtc() },
            service: {
                name: 'Nightly import',
                description: 'Loads the ledger export',
            },
        });

        const ai = await getAIMember(ctx, aiId);
        await postMembershipRemoval(ctx, ai);
        const aiSeat = (await ctx.GET<MembershipReadEntity>(
            membershipResource(aiId),
        )).body().toValue();
        assertStrictEquals(aiSeat.state, 'removed');
        assertStrictEquals(aiSeat.identity_kind, 'service');
        assertStrictEquals(
            (await getAIMemberEntity(ctx, aiId))
                .query('status').toNumber(),
            200,
        );
        const aiRead = await assertRejects(
            () => getAIMember(ctx, aiId),
            RequestError,
        );
        assertStrictEquals(aiRead.status, HTTP_NOT_FOUND);

        const service = await getServiceMember(ctx, serviceId);
        await postMembershipRemoval(ctx, service);
        const serviceSeat = (
            await ctx.GET<MembershipReadEntity>(
                membershipResource(serviceId),
            )
        ).body().toValue();
        assertStrictEquals(serviceSeat.state, 'removed');
        assertStrictEquals(serviceSeat.identity_kind, 'service');
        assertStrictEquals(
            (await getServiceMemberEntity(ctx, serviceId))
                .query('status').toNumber(),
            200,
        );
        const serviceRead = await assertRejects(
            () => getServiceMember(ctx, serviceId),
            RequestError,
        );
        assertStrictEquals(serviceRead.status, HTTP_NOT_FOUND);
    },
);

// A service identity, written first, then seated through
// the item PUT, with no ai-agents/ or services/ document in
// the organization.
async function seatServiceIdentity(
    db: MemoryDbAdapter,
    id: string,
): Promise<void> {
    await seedServiceIdentity(db, id);
    const token = await organizationToken();
    const seated = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + STARK + '/invitations/'
            + membershipNameOf(STARK, id),
        token,
        body: { state: 'accepted', type: 'member', at: nowUtc() },
        headers: { 'If-None-Match': '*' },
    }));
    assertStrictEquals(seated.status, 201);
    await seated.body?.cancel();
}

// One member-kind rule for every reader (Review Focus 1):
// a member is human if and only if its identity's kind is
// 'person', so the palette's and the people picker's
// roster, member detail, the members page, and the people
// count all read a documentless service member as no
// human, while its seat still counts.
Deno.test('a documentless service member is no reader\'s'
    + ' human',
async () => {
    const { db, ctx } = await adminContext();
    const id = generateIdentifier();
    await seatServiceIdentity(db, id);
    const seatsP = getOrganizationSeats(ctx);
    assertEquals({
        humanMembers: (await getHumanMembers(ctx))
            .map((m) => m.idForLink()),
        humanMember: await getHumanMember(ctx, id),
        members: (await getMembers(ctx))
            .filter(isHumanMember)
            .map((m) => m.idForLink()),
        activePeopleCount: (
            await getOrganizationStats(ctx, seatsP)
        ).activePeopleCount,
        seats: (await seatsP).length,
    }, {
        humanMembers: ['XXZruirZyAOoRpNxaDnpSA'],
        humanMember: null,
        members: ['XXZruirZyAOoRpNxaDnpSA'],
        activePeopleCount: 1,
        seats: 2,
    });
});
