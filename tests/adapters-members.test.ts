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
import {
    IN_PROCESS_ORIGIN,
    inPageContext,
    inProcessFetch,
    recordedContext,
} from './in-page-facade.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import type { RequestContext } from
    '../client/request-context.ts';
import { createAppClient } from '../web-app/app/client.ts';
import {
    recordingFetch,
    type SentRequest,
} from './fixtures/recording-fetch.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { sharedMockDb } from './mock-seed.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';
import { deriveIdentityPii } from
    '../api/derive-identity-spine.ts';
import {
    buildHumanMemberMap,
    featuredHumanMembers,
    getAdminSeatIds,
    getHumanMember,
    getHumanMembers,
    postHumanMemberCreation,
    postMembershipRemoval,
    putMemberPii,
    putMembershipProfile,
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
import {
    getOrganizationSeats,
    getOrganizationStats,
} from '../client/admin.ts';
import {
    isHumanMember,
    nowUtc,
    type HumanMember,
    type MembershipEntity,
    type MembershipProfileEntity,
    type MembershipReadEntity,
} from '../shared/types.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
    HTTP_NOT_FOUND,
    HTTP_PRECONDITION_FAILED,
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

function profileResource(identityId: string): string {
    return membershipResource(identityId) + '/profile';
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
            id: string; kind: string;
        }>('identities/' + ALICE)).body().toValue();
        assertStrictEquals(row.kind, 'person');
        const profile = (await ctx.GET<MembershipProfileEntity>(
            profileResource(ALICE),
        )).body().toValue();
        assertStrictEquals(profile.title, 'Engineer');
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
            profile: {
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
        await postMembershipRemoval(ctx, member.member);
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
    'putMembershipProfile updates the membership profile',
    async () => {
        const { db, ctx } = await adminContext();
        await seedCurrentMember(db);
        await seedHumanMember(db, ALICE, 'Original Name');
        const detail = await getHumanMember(ctx, ALICE);
        assert(detail !== null);
        const saved = await putMembershipProfile(
            ctx, ALICE, {
                latch: detail.profileLatch,
                body: {
                    title: 'Lead',
                    department: 'Product',
                    strengths: [],
                    team_dimensions: {},
                },
            },
        );
        const after = await ctx.GET<MembershipProfileEntity>(
            profileResource(ALICE),
        );
        assertStrictEquals(after.body().toValue().title, 'Lead');
        // The verb answers the head a read then finds.
        assertEquals(
            saved.body().toValue(), after.body().toValue(),
        );
        assertStrictEquals(
            saved.query('header.etag').toText(),
            after.query('header.etag').toText(),
        );
    },
);

const SEEDED_PROFILE = {
    present: true,
    title: 'product_manager',
    department: 'Product',
    strengths: [],
    team_dimensions: {},
};

Deno.test('getHumanMembers returns each seat\'s profile as read',
async () => {
    const { db, ctx } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Profiled Member');
    assertEquals(
        Object.fromEntries(
            (await getHumanMembers(ctx)).map((member) => [
                member.idForLink(), member.profile(),
            ]),
        ),
        {
            XXZruirZyAOoRpNxaDnpSA: { present: false },
            [id]: SEEDED_PROFILE,
        },
    );
});

Deno.test('an organization admin\'s palette features six members',
async () => {
    const ctx = inPageContext(
        await sharedMockDb(), await organizationToken(),
    );
    assertStrictEquals(
        featuredHumanMembers(await getHumanMembers(ctx)).length,
        6,
    );
});

Deno.test('getHumanMember reads a seat with no profile as absent',
async () => {
    const { db, ctx } = await adminContext();
    const never = generateIdentifier();
    await seedSeat(db, STARK, never, 'member');
    const removed = generateIdentifier();
    await seedHumanMember(db, removed, 'Removed Profile');
    const held = await getHumanMember(ctx, removed);
    assert(held !== null && held.profileLatch !== 'creates');
    await ctx.DELETE(profileResource(removed), held.profileLatch);
    const reads = await Promise.all([never, removed].map(
        (id) => getHumanMember(ctx, id),
    ));
    assertEquals(
        reads.map((read) => [
            read?.member.profile(), read?.profileLatch,
        ]),
        [
            [{ present: false }, 'creates'],
            [{ present: false }, 'creates'],
        ],
    );
});

Deno.test('getHumanMember lets a member\'s 403 through',
async () => {
    const { db } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Profiled Member');
    const member = generateIdentifier();
    await seedSeat(db, STARK, member, 'member');
    const ctx = inPageContext(
        db, await organizationToken(member, STARK),
    );
    const err = await assertRejects(
        () => getHumanMember(ctx, id),
        RequestError,
    );
    assertStrictEquals(err.status, HTTP_FORBIDDEN);
    assertStrictEquals(
        err.message,
        'forbidden: GET /' + profileResource(id)
            + ' requires a role this principal lacks ()',
    );
});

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

Deno.test(
    'postMembershipRemoval removes the membership',
    async () => {
        const { db, ctx } = await adminContext();
        const id = generateIdentifier();
        await seedHumanMember(db, id, 'Leaving Member');
        const member = await getHumanMember(ctx, id);
        assert(member !== null);
        await postMembershipRemoval(ctx, member.member);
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
        await postMembershipRemoval(ctx, member.member);
        assertEquals(
            sent.map((r) => [r.method, r.ifMatch]), [
                [
                    'PUT',
                    member.member.membership
                        .query('header.etag').toText(),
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

const MEMBER_PII = {
    name: 'Saved Member',
    email: 'saved@example.com',
    phone: '',
    bio: '',
};

Deno.test('a member save latches the profile read it was formed'
    + ' from', async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    const pii = detail.member.pii();
    assert(!pii.deleted);
    const latch = detail.profileLatch;
    assert(latch !== 'creates');
    sent.length = 0;
    await putMembershipProfile(
        ctx, id, { latch, body: MEMBER_DETAIL },
    );
    await putMemberPii(
        ctx, id, { current: pii, body: MEMBER_PII },
    );
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch]),
        [
            [
                'PUT', '/api/' + profileResource(id),
                latch[0].query('header.etag').toText(),
            ],
            [
                'PUT', '/api/identities/' + id + '/pii',
                pii.message.query('header.etag').toText(),
            ],
        ],
    );
});

Deno.test('a save where the seat had none creates with'
    + ' If-None-Match: *', async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedSeat(db, STARK, id, 'member');
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    sent.length = 0;
    await putMembershipProfile(
        ctx, id,
        { latch: detail.profileLatch, body: MEMBER_DETAIL },
    );
    assertEquals(
        sent.map((r) => [
            r.method, r.path, r.ifMatch, r.ifNoneMatch,
        ]),
        [['PUT', '/api/' + profileResource(id), null, '*']],
    );
    assertEquals(
        (await ctx.GET<MembershipProfileEntity>(
            profileResource(id),
        )).body().toValue(),
        { id: membershipNameOf(STARK, id), ...MEMBER_DETAIL },
    );
});

// A write's If-None-Match and If-Match, with the status it
// was answered with.
type Answered = readonly [string | null, string | null, number];

// A context that records every request it sends and, for
// each PUT, the status it was answered with.
async function answeredContext(db: MemoryDbAdapter): Promise<{
    readonly ctx: RequestContext;
    readonly sent: SentRequest[];
    readonly answered: Answered[];
}> {
    const answered: Answered[] = [];
    const recorded = recordingFetch(inProcessFetch(db));
    const ctx = createAppClient(createHttpFacade(
        IN_PROCESS_ORIGIN,
        async (input, init) => {
            const response = await recorded.fetch(input, init);
            const request = recorded.sent.at(-1)!;
            if (request.method === 'PUT') {
                answered.push([
                    request.ifNoneMatch,
                    request.ifMatch,
                    response.status,
                ]);
            }
            return response;
        },
        TEST_GIT_SHA,
    )).requestContext(await organizationToken());
    return { ctx, sent: recorded.sent, answered };
}

Deno.test('two saves in a row replace the created profile',
async () => {
    const { db } = await adminContext();
    const { ctx, answered } = await answeredContext(db);
    const id = generateIdentifier();
    await seedSeat(db, STARK, id, 'member');
    const first = await getHumanMember(ctx, id);
    assert(first !== null);
    await putMembershipProfile(
        ctx, id,
        { latch: first.profileLatch, body: MEMBER_DETAIL },
    );
    const second = await getHumanMember(ctx, id);
    assert(second !== null);
    const latch = second.profileLatch;
    assert(latch !== 'creates');
    await putMembershipProfile(ctx, id, {
        latch, body: { ...MEMBER_DETAIL, title: 'Principal' },
    });
    assertEquals(answered, [
        ['*', null, 201],
        [null, latch[0].query('header.etag').toText(), 200],
    ]);
    assertStrictEquals(
        (await ctx.GET<MembershipProfileEntity>(
            profileResource(id),
        )).body().toValue().title,
        'Principal',
    );
});

Deno.test('a second save latches the head the first one landed',
async () => {
    const { db } = await adminContext();
    const { ctx, sent, answered } = await answeredContext(db);
    const id = generateIdentifier();
    await seedSeat(db, STARK, id, 'member');
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    sent.length = 0;
    const saved = await putMembershipProfile(
        ctx, id,
        { latch: detail.profileLatch, body: MEMBER_DETAIL },
    );
    await putMembershipProfile(ctx, id, {
        latch: [saved],
        body: { ...MEMBER_DETAIL, title: 'Principal' },
    });
    // No read between the two: the second save holds the
    // first one's answer.
    assertEquals(sent.map((r) => r.method), ['PUT', 'PUT']);
    assertEquals(answered, [
        ['*', null, 201],
        [null, saved.query('header.etag').toText(), 200],
    ]);
    assertStrictEquals(
        (await ctx.GET<MembershipProfileEntity>(
            profileResource(id),
        )).body().toValue().title,
        'Principal',
    );
});

// A contact-only edit sends the profile it read: the page
// latches that answer too.
Deno.test('a save that changes nothing answers the head it left',
async () => {
    const { db } = await adminContext();
    const { ctx, answered } = await answeredContext(db);
    const id = generateIdentifier();
    await seedSeat(db, STARK, id, 'member');
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    const first = await putMembershipProfile(
        ctx, id,
        { latch: detail.profileLatch, body: MEMBER_DETAIL },
    );
    const second = await putMembershipProfile(
        ctx, id, { latch: [first], body: MEMBER_DETAIL },
    );
    await putMembershipProfile(ctx, id, {
        latch: [second],
        body: { ...MEMBER_DETAIL, title: 'Principal' },
    });
    const etag = first.query('header.etag').toText();
    assertEquals(answered, [
        ['*', null, 201],
        [null, etag, 200],
        [null, etag, 200],
    ]);
});

Deno.test('a profile save over a newer head is refused',
async () => {
    const { db, ctx } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    await putMembershipProfile(
        ctx, id,
        { latch: detail.profileLatch, body: MEMBER_DETAIL },
    );
    const err = await assertRejects(
        () => putMembershipProfile(ctx, id, {
            latch: detail.profileLatch,
            body: { ...MEMBER_DETAIL, title: 'Principal' },
        }),
        RequestError,
    );
    assertStrictEquals(err.status, HTTP_PRECONDITION_FAILED);
    assertStrictEquals(
        (await ctx.GET<MembershipProfileEntity>(
            profileResource(id),
        )).body().toValue().title,
        'Lead',
    );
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
        responseMessage<MembershipReadEntity>({
            id: membershipNameOf(organization, identity),
            organization_id: organization,
            identity_id: identity,
            type: 'member',
            state: 'accepted',
            at,
            identity_kind: 'person',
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
        await postMembershipRemoval(ctx, member.member);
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
