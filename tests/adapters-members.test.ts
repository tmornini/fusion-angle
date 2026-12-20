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
    deleteMemberPii,
    featuredHumanMembers,
    getAdminSeatIds,
    getHumanMember,
    getHumanMembers,
    postMembershipRemoval,
    putMemberPii,
    putMembershipProfile,
    subscribeHumanMemberChanges,
} from '../client/members.ts';
import { getAIMember } from '../client/ai-members.ts';
import { getServiceMember } from '../client/service-members.ts';
import { getMembers } from '../client/members-union.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
} from './membership-fixtures.ts';
import {
    getOrganizationSeats,
    getOrganizationStats,
} from '../client/admin.ts';
import {
    isHumanMember,
    nowUtc,
    type AIAgentEntity,
    type HumanMember,
    type MemberPiiBody,
    type MembershipEntity,
    type MembershipProfileEntity,
    type MembershipReadEntity,
    type ServiceEntity,
} from '../shared/types.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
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

const ALICE = 'xdaJyuuPyHfffCGLhqDrOQ';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const SARAH_CHEN = 'MQFcPtrZPIGjMCRAXtZUnA';

function membershipResource(identityId: string): string {
    return 'organizations/' + STARK + '/invitations/'
        + membershipNameOf(STARK, identityId);
}

function profileResource(identityId: string): string {
    return membershipResource(identityId) + '/profile';
}

function memberPiiResource(identityId: string): string {
    return membershipResource(identityId) + '/pii';
}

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

Deno.test('a plain member\'s palette features six members',
async () => {
    const ctx = inPageContext(
        await sharedMockDb(),
        await organizationToken(SARAH_CHEN),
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

Deno.test('getHumanMember reads a co-member\'s profile for a'
    + ' plain member', async () => {
    const { db, ctx: admin } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Profiled Member');
    const never = generateIdentifier();
    await seedSeat(db, STARK, never, 'member');
    const removed = generateIdentifier();
    await seedHumanMember(db, removed, 'Removed Profile');
    const held = await getHumanMember(admin, removed);
    assert(held !== null && held.profileLatch !== 'creates');
    await admin.DELETE(profileResource(removed), held.profileLatch);
    const member = generateIdentifier();
    await seedSeat(db, STARK, member, 'member');
    const ctx = inPageContext(
        db, await organizationToken(member, STARK),
    );
    const detail = await getHumanMember(ctx, id);
    assert(detail !== null);
    assertEquals(detail.member.profile(), SEEDED_PROFILE);
    assertEquals(detail.member.pii(), {
        present: true,
        name: 'Profiled Member',
        email: `${id}@example.com`.toLowerCase(),
        phone: '',
        bio: '',
    });
    assert(detail.profileLatch !== 'creates');
    assert(detail.piiLatch !== 'creates');
    assertStrictEquals(
        detail.piiLatch[0].query('header.etag').toText(),
        (await ctx.GET<MemberPiiBody>(memberPiiResource(id)))
            .query('header.etag').toText(),
    );
    const reads = await Promise.all([never, removed].map(
        (seat) => getHumanMember(ctx, seat),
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

// One person seated at two organizations, whose details
// there differ by their phone.
Deno.test('getHumanMember reads the session organization\'s'
    + ' member PII', async () => {
    const { db } = await adminContext();
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Two Seats');
    const details = {
        name: 'Two Seats',
        email: `${id}@example.com`.toLowerCase(),
        bio: '',
    };
    await landMemberPii(
        db, STARK, id, { ...details, phone: '555-0101' },
    );
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedSeat(db, WAYNE, id, 'member');
    await landMemberPii(
        db, WAYNE, id, { ...details, phone: '555-0202' },
    );
    const phoneAt = async (organization: string) => {
        const detail = await getHumanMember(
            inPageContext(
                db, await organizationToken(TONY, organization),
            ),
            id,
        );
        assert(detail !== null);
        const pii = detail.member.pii();
        assert(pii.present);
        return pii.phone;
    };
    assertEquals(
        [await phoneAt(STARK), await phoneAt(WAYNE)],
        ['555-0101', '555-0202'],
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
};

// The four fields a member's form holds, each changed from
// the seeded ones.
const MEMBER_PII: MemberPiiBody = {
    name: 'Saved Member',
    email: 'saved@example.com',
    phone: '555-0100',
    bio: 'Saves things.',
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
    const latch = detail.profileLatch;
    assert(latch !== 'creates');
    const piiLatch = detail.piiLatch;
    assert(piiLatch !== 'creates');
    sent.length = 0;
    await putMembershipProfile(
        ctx, id, { latch, body: MEMBER_DETAIL },
    );
    await putMemberPii(
        ctx, id, { latch: piiLatch, body: MEMBER_PII },
    );
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch]),
        [
            [
                'PUT', '/api/' + profileResource(id),
                latch[0].query('header.etag').toText(),
            ],
            [
                'PUT', '/api/' + memberPiiResource(id),
                piiLatch[0].query('header.etag').toText(),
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

function sentPiiOf(
    sent: readonly { path: string; body: string | null }[],
    id: string,
): unknown {
    const put = sent.find(
        (r) => r.path.endsWith('/' + memberPiiResource(id)),
    );
    assert(put !== undefined && put.body !== null);
    return JSON.parse(put.body);
}

Deno.test('a member save sends the four fields the form holds',
async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    sent.length = 0;
    await putMemberPii(
        ctx, id, { latch: member.piiLatch, body: MEMBER_PII },
    );
    assertEquals(sentPiiOf(sent, id), MEMBER_PII);
    assertEquals(
        (await ctx.GET<MemberPiiBody>(memberPiiResource(id)))
            .body().toValue(),
        MEMBER_PII,
    );
    assertEquals(await deriveIdentityPii(db, id), {
        id,
        name: 'Original Name',
        email: `${id}@example.com`.toLowerCase(),
        phone: '',
        bio: '',
    });
});

Deno.test('a member save over a removed member PII creates it,'
    + ' and a second from the same read is 412', async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    await landMemberPiiRemoval(db, STARK, id);
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    assertEquals(member.member.pii(), { present: false });
    assertStrictEquals(member.piiLatch, 'creates');
    sent.length = 0;
    const saved = await putMemberPii(
        ctx, id, { latch: member.piiLatch, body: MEMBER_PII },
    );
    assertEquals(
        sent.map((r) => [r.method, r.ifMatch, r.ifNoneMatch]),
        [['PUT', null, '*']],
    );
    assertEquals(sentPiiOf(sent, id), MEMBER_PII);
    assertStrictEquals(saved.query('status').toNumber(), 201);
    const err = await assertRejects(
        () => putMemberPii(ctx, id, {
            latch: member.piiLatch,
            body: { ...MEMBER_PII, phone: '555-0199' },
        }),
        RequestError,
    );
    assertStrictEquals(err.status, HTTP_PRECONDITION_FAILED);
    assertEquals(
        (await ctx.GET<MemberPiiBody>(memberPiiResource(id)))
            .body().toValue(),
        MEMBER_PII,
    );
});

Deno.test('deleteMemberPii removes the seat\'s member PII on the'
    + ' organization\'s door, latched on its read', async () => {
    const { db } = await adminContext();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    const id = generateIdentifier();
    await seedHumanMember(db, id, 'Original Name');
    const member = await getHumanMember(ctx, id);
    assert(member !== null);
    const piiLatch = member.piiLatch;
    assert(piiLatch !== 'creates');
    sent.length = 0;
    let humans = 0;
    const stopHumans = subscribeHumanMemberChanges(() => {
        humans += 1;
    });
    try {
        await deleteMemberPii(ctx, id, piiLatch);
    } finally {
        stopHumans();
    }
    assertStrictEquals(humans, 1);
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch]),
        [[
            'DELETE', '/api/' + memberPiiResource(id),
            piiLatch[0].query('header.etag').toText(),
        ]],
    );
    const after = await getHumanMember(ctx, id);
    assert(after !== null);
    assertEquals(after.member.pii(), { present: false });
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
            pii: {
                name: 'Seated ' + identity,
                email: '',
                phone: '',
                bio: '',
            },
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

        const { member: ai } = await getAIMember(ctx, aiId);
        await postMembershipRemoval(ctx, ai);
        const aiSeat = (await ctx.GET<MembershipReadEntity>(
            membershipResource(aiId),
        )).body().toValue();
        assertStrictEquals(aiSeat.state, 'removed');
        assertStrictEquals(aiSeat.identity_kind, 'service');
        assertStrictEquals(
            (await ctx.GET<AIAgentEntity>(
                'organizations/' + STARK + '/ai-agents/' + aiId,
            )).query('status').toNumber(),
            200,
        );
        const aiRead = await assertRejects(
            () => getAIMember(ctx, aiId),
            RequestError,
        );
        assertStrictEquals(aiRead.status, HTTP_NOT_FOUND);

        const { member: service } = await getServiceMember(
            ctx, serviceId,
        );
        await postMembershipRemoval(ctx, service);
        const serviceSeat = (
            await ctx.GET<MembershipReadEntity>(
                membershipResource(serviceId),
            )
        ).body().toValue();
        assertStrictEquals(serviceSeat.state, 'removed');
        assertStrictEquals(serviceSeat.identity_kind, 'service');
        assertStrictEquals(
            (await ctx.GET<ServiceEntity>(
                'organizations/' + STARK + '/services/' + serviceId,
            )).query('status').toNumber(),
            200,
        );
        const serviceRead = await assertRejects(
            () => getServiceMember(ctx, serviceId),
            RequestError,
        );
        assertStrictEquals(serviceRead.status, HTTP_NOT_FOUND);
    },
);

// A service identity, written first, then seated below the
// table, with no ai-agents/ or services/ document in the
// organization.
async function seatServiceIdentity(
    db: MemoryDbAdapter,
    id: string,
): Promise<void> {
    await seedServiceIdentity(db, id);
    await seedSeat(db, STARK, id, 'member', nowUtc());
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
