import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { RequestError } from '../shared/http-errors.ts';
import { withLocalStorageAsync } from
    './fixtures/local-storage.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    IN_PROCESS_ORIGIN,
    inPageContext,
    inProcessFetch,
    recordedContext,
} from './in-page-facade.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import { handleRequest } from '../api/api.ts';
import {
    apiRequest,
    invitationLatched,
} from './http-fixtures.ts';
import { createAppClient } from
    '../web-app/app/client.ts';
import { organizationToken } from './token-fixtures.ts';
import { adminContext } from './context-fixtures.ts';
import {
    getMembers,
    getFormerMembers,
    getMemberMap,
    humanMemberEmail,
    memberName,
    memberPiiName,
    MEMBER_WITHOUT_PII_NAME,
    queryMembershipEntities,
} from '../client/members-union.ts';
import {
    HumanMember,
    isHumanMember,
    isAIMember,
} from '../shared/types.ts';
import type {
    MemberId,
    Member,
    MembershipEntity,
    MembershipReadEntity,
} from '../shared/types.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    SYSTEM_MEMBER_NAME,
    SYSTEM_MEMBER_ID,
    nowUtc,
} from '../shared/types.ts';
import {
    seedHumanMember,
    seedAIMember,
    firstProviderModel,
    makeHumanMember,
    makeHumanMemberWithoutPii,
    makeUnaddressedHumanMember,
} from './member-fixtures.ts';
import { landMemberPiiRemoval } from './membership-fixtures.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import {
    WRITE_RESPONSE_SPECS,
} from '../api/routes.ts';
import {
    formWriteMessagePair,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    postMembershipRemoval,
    getHumanMember,
} from '../client/members.ts';
import { FORMER_MEMBER_NAME } from '../shared/types.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';

const MEMBER_ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';

const NULL_STORAGE: Partial<Storage> = {
    getItem: () => null,
    setItem: () => {},
};

async function setupSeeded(): Promise<{
    db: MemoryDbAdapter;
    humanId: string;
    aiId: string;
}> {
    const db = memoryDbAdapter();
    const humanId = generateIdentifier();
    const aiId = generateIdentifier();
    await seedAdminSchema(db);
    await seedHumanMember(
        db, humanId, 'Sarah Test',
    );
    await seedAIMember(
        db, aiId, 'Claude Opus',
    );
    return { db, humanId, aiId };
}

Deno.test(
    'getMembers omits system; getMemberMap'
    + ' resolves it as an author',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(
            db, generateIdentifier(), 'Sarah Chen',
        );
        const ctx = inPageContext(db, await organizationToken());
        const roster = await getMembers(ctx);
        assert(
            !roster.some(
                w => w.idForLink() === SYSTEM_MEMBER_ID,
            ),
            'roster excludes the system member',
        );
        const map = await getMemberMap(ctx);
        assertStrictEquals(
            memberName(map, SYSTEM_MEMBER_ID),
            SYSTEM_MEMBER_NAME,
        );
    }),
);

Deno.test(
    'getMembers returns humans and AIs unioned'
    + ' with correct kind discriminator',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, humanId, aiId } = await setupSeeded();
        const ctx = inPageContext(db, await organizationToken());
        const members = await getMembers(ctx);
        assertStrictEquals(members.length, 3);
        const human = members.find(
            m => m.idForLink() === humanId,
        );
        const ai = members.find(isAIMember)!;
        assert(human);
        assert(isHumanMember(human));
        assert(ai);
        assertStrictEquals(human.kind, 'human');
        assertStrictEquals(ai.kind, 'ai');
        assertStrictEquals(
            ai.idForLink(), aiId,
        );
    }),
);

// Former adapters-state-events pin: bulk member lifecycle
// is the GET-stamped members collection — spans kinds and
// never admits a foreign entity id (idea) as a member.
Deno.test(
    'getMembers spans kinds and excludes an idea',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, humanId, aiId } = await setupSeeded();
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        await ctx.PUT('organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
            + 'fndCYAsXazdzMUlEGMNIZw', {
            title: 'I',
            position: 1,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'active',
        });
        const members = await getMembers(ctx);
        const ids = members.map(m => m.idForLink());
        assert(ids.includes(humanId));
        assert(ids.includes(aiId));
        assert(
            !ids.includes('fndCYAsXazdzMUlEGMNIZw'),
            'idea must not leak into members',
        );
    }),
);

Deno.test(
    'getMemberMap keys by id with both kinds'
    + ' present',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, humanId, aiId } = await setupSeeded();
        const ctx = inPageContext(db, await organizationToken());
        const map = await getMemberMap(ctx);
        assertStrictEquals(map.size, 4);
        const human = map.get(humanId)!;
        const ai = map.get(aiId)!;
        assert(human);
        assert(ai);
        assertStrictEquals(human.kind, 'human');
        assertStrictEquals(ai.kind, 'ai');
    }),
);

Deno.test(
    'memberName returns the display name for'
    + ' both human and AI kinds',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, humanId, aiId } = await setupSeeded();
        const ctx = inPageContext(db, await organizationToken());
        const map = await getMemberMap(ctx);
        assertStrictEquals(
            memberName(map, humanId),
            'Sarah Test',
        );
        assertStrictEquals(
            memberName(map, aiId),
            'Claude Opus',
        );
    }),
);

Deno.test(
    'memberName is polymorphic across human'
    + ' and AI kinds',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, humanId, aiId } = await setupSeeded();
        const ctx = inPageContext(db, await organizationToken());
        const map = await getMemberMap(ctx);
        assertStrictEquals(
            memberName(map, humanId),
            'Sarah Test',
        );
        assertStrictEquals(
            memberName(map, aiId),
            'Claude Opus',
        );
    }),
);

Deno.test(
    'memberName throws on missing id (matches'
    + ' personName contract)',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const map = new Map<MemberId, Member>();
        assertThrows(
            () => memberName(map, 'hw_missing'),
            Error,
            'unknown member',
        );
    }),
);

Deno.test(
    'getMembers on a schema-only db is the'
    + ' seated root admin',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { ctx } = await adminContext();
        const members = await getMembers(ctx);
        assertStrictEquals(members.length, 1);
        assertStrictEquals(
            members[0]?.idForLink(), 'XXZruirZyAOoRpNxaDnpSA',
        );
        assert(
            members[0] !== undefined
            && isHumanMember(members[0]),
        );
        assertStrictEquals(
            memberName(
                await getMemberMap(ctx), 'XXZruirZyAOoRpNxaDnpSA',
            ),
            MEMBER_WITHOUT_PII_NAME,
        );
    }),
);

Deno.test(
    'memberName degrades visibly when a seat holds no'
    + ' member PII',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        const { seedSeat } = await import(
            './root-admin-fixture.ts'
        );
        const {
            postIdentityDocumentOp,
            identityDocumentBodyOf,
        } = await import('../api/routes.ts');
        const identityBody = identityDocumentBodyOf('person');
        const spec = WRITE_RESPONSE_SPECS['identities/:id'];
        if (spec === undefined || !('conditional' in spec)) {
            throw new Error('no identities/:id spec');
        }
        const memberId = generateIdentifier();
        const messagePair = await formWriteMessagePair({
            method: 'PUT',
            pathname: '/identities/' + memberId,
            routePattern: 'identities/:id',
            routeSegments: ['identities', ':id'],
            pathSegments: [
                'identities', memberId,
            ],
            headerFields: [],
            body: identityBody,
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            organization: undefined,
            event: EVENT_FOR_NOBODY,
            responseBody: spec.successBody?.(
                [memberId], identityBody,
                SYSTEM_MEMBER_ID, undefined,
            ),
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
        });
        await postIdentityDocumentOp(
            db, memberId, identityBody,
            SYSTEM_MEMBER_ID, messagePair,
        );
        await seedSeat(
            db, 'AjdvjuECVZEgZoFajaIEkg', memberId, 'member',
        );
        const ctx = inPageContext(db, await organizationToken());
        const map = await getMemberMap(ctx);
        assertStrictEquals(
            memberName(map, memberId),
            MEMBER_WITHOUT_PII_NAME,
        );
    }),
);

Deno.test(
    'getMembers names each member by the roster\'s member'
    + ' PII; a removed one reads Member without PII',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, ctx } = await adminContext();
        const aliceId = generateIdentifier();
        const bobId = generateIdentifier();
        const agentId = generateIdentifier();
        await seedHumanMember(
            db, aliceId, 'Alice Test',
        );
        await seedHumanMember(db, bobId, 'Bob Test');
        await landMemberPiiRemoval(db, MEMBER_ORGANIZATION, bobId);
        await seedAIMember(
            db, agentId, 'Claude Opus',
        );
        const members = await getMembers(ctx);
        const bob = members.find(m => m.idForLink() === bobId);
        assert(bob && isHumanMember(bob));
        assertEquals(bob.pii(), { present: false });
        const alice = members.find(
            m => m.idForLink() === aliceId,
        );
        assert(alice && isHumanMember(alice));
        const pii = alice.pii();
        assert(pii.present);
        if (pii.present) {
            assertStrictEquals(pii.name, 'Alice Test');
        }
        const agent = members.find(
            m => m.idForLink() === agentId,
        );
        assert(agent && isAIMember(agent));
        assertStrictEquals(agent.name(), 'Claude Opus');
        const map = await getMemberMap(ctx);
        assertStrictEquals(
            memberName(map, aliceId), 'Alice Test',
        );
        assertStrictEquals(
            memberName(map, bobId), MEMBER_WITHOUT_PII_NAME,
        );
    }),
);

Deno.test(
    'a plain member\'s map names a co-member by the roster\'s'
    + ' member PII and sends no PII request',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db } = await adminContext();
        const aliceId = generateIdentifier();
        const bobId = generateIdentifier();
        await seedHumanMember(db, aliceId, 'Alice Test');
        await seedHumanMember(db, bobId, 'Bob Test');
        const { ctx, sent } = recordedContext(
            db, await organizationToken(aliceId),
        );
        const map = await getMemberMap(ctx);
        const bob = map.get(bobId);
        assert(bob && isHumanMember(bob));
        assertEquals(bob.pii(), {
            present: true,
            name: 'Bob Test',
            email: `${bobId}@example.com`.toLowerCase(),
            phone: '',
            bio: '',
        });
        assertEquals(
            sent.filter((row) => row.path.endsWith('/pii')),
            [],
        );
        assertStrictEquals(memberName(map, bobId), 'Bob Test');
        assertStrictEquals(
            memberName(map, aliceId), 'Alice Test',
        );
        assertStrictEquals(
            memberName(map, 'XXZruirZyAOoRpNxaDnpSA'),
            MEMBER_WITHOUT_PII_NAME,
        );
    }),
);

Deno.test(
    'a plain member\'s map reads a co-member whose member PII'
    + ' was removed as Member without PII',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db } = await adminContext();
        const aliceId = generateIdentifier();
        const bobId = generateIdentifier();
        await seedHumanMember(db, aliceId, 'Alice Test');
        await seedHumanMember(db, bobId, 'Bob Test');
        await landMemberPiiRemoval(db, MEMBER_ORGANIZATION, bobId);
        const ctx = inPageContext(
            db, await organizationToken(aliceId),
        );
        const map = await getMemberMap(ctx);
        const bob = map.get(bobId);
        assert(bob && isHumanMember(bob));
        assertEquals(bob.pii(), { present: false });
        assertStrictEquals(
            'pii' in bob.membership.body().toValue(), false,
        );
        assertStrictEquals(
            memberName(map, bobId), MEMBER_WITHOUT_PII_NAME,
        );
    }),
);

Deno.test(
    'getMembers carries each human seat\'s profile as the'
    + ' roster read it',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, ctx } = await adminContext();
        const aliceId = generateIdentifier();
        await seedHumanMember(
            db, aliceId, 'Alice Test',
        );
        const profiles = Object.fromEntries(
            (await getMembers(ctx)).filter(isHumanMember)
                .map((m) => [m.idForLink(), m.profile()]),
        );
        assertEquals(profiles, {
            XXZruirZyAOoRpNxaDnpSA: { present: false },
            [aliceId]: {
                present: true,
                title: 'product_manager',
                department: 'Product',
                strengths: [],
            },
        });
    }),
);

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

Deno.test(
    'an admin cannot seat a membership-less identity'
    + ' by writing its document',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, ctx } = await adminContext();
        const id = generateIdentifier();
        const before = (await db.messagePairs.getAll()).length;
        const err = await assertRejects(
            () => ctx.PUT(
                'identities/' + id, { kind: 'person' },
            ),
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
    }),
);

// A removed seat leaves the roster, not the ledger. The
// map must still name what the leaver authored — as a
// former member, never as an unknown id — and name them
// again once re-seated.
Deno.test(
    'getMemberMap names a de-seated member Former member,'
    + ' off the roster, and by name again once re-seated',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, ctx } = await adminContext();
        const leaverId = generateIdentifier();
        await seedHumanMember(db, leaverId, 'Lisa Leaver');
        assertStrictEquals(
            memberName(await getMemberMap(ctx), leaverId),
            'Lisa Leaver',
        );
        const leaver = await getHumanMember(ctx, leaverId);
        assert(leaver !== null);
        await postMembershipRemoval(ctx, leaver.member);
        const map = await getMemberMap(ctx);
        const former = map.get(leaverId);
        assert(former !== undefined, 'former member mapped');
        assertStrictEquals(former.kind, 'former');
        assertStrictEquals(
            memberName(map, leaverId), FORMER_MEMBER_NAME,
        );
        assert(
            !(await getMembers(ctx)).some(
                m => m.idForLink() === leaverId,
            ),
            'a former member is not a roster row',
        );
        // seedSeat is a genesis. It does not land over
        // the removed head. Re-seat through the live
        // transition, latched on that head.
        const organization = 'AjdvjuECVZEgZoFajaIEkg';
        const item = 'organizations/' + organization
            + '/invitations/'
            + membershipNameOf(organization, leaverId);
        const held = await ctx.GET<MembershipEntity>(item);
        await ctx.PUT(item, {
            state: 'accepted',
            type: 'member',
            at: nowUtc(),
        }, [held]);
        assertStrictEquals(
            memberName(await getMemberMap(ctx), leaverId),
            'Lisa Leaver',
        );
    }),
);

Deno.test(
    'getFormerMembers reads ?state=removed once',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        const urls: string[] = [];
        const inner = inProcessFetch(db);
        const recording: typeof fetch = async (
            input, init,
        ) => {
            const request = new Request(input, init);
            urls.push(request.url);
            return inner(request);
        };
        const ctx = createAppClient(createHttpFacade(
            IN_PROCESS_ORIGIN, recording, TEST_GIT_SHA,
        )).requestContext(await organizationToken());
        const former = await getFormerMembers(ctx);
        assertStrictEquals(former.length, 0);
        assertStrictEquals(urls.length, 1);
        const url = new URL(urls[0]!);
        assertStrictEquals(
            url.pathname,
            '/api/organizations/AjdvjuECVZEgZoFajaIEkg'
                + '/memberships/',
        );
        assertStrictEquals(url.search, '?state=removed');
        assertStrictEquals(
            url.search.match(/state=/g)?.length, 1,
        );
    }),
);

// The statement's answer names the membership head its
// removal latches.
async function postMember(
    db: MemoryDbAdapter,
    body: Record<string, unknown>,
): Promise<string> {
    const response = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/memberships/',
        token: await organizationToken(),
        body,
    }));
    assertStrictEquals(response.status, 201);
    await response.body?.cancel();
    const etag = response.headers.get('ETag');
    assert(etag !== null);
    return etag;
}

Deno.test(
    'getMembers never reads an AI or service member'
    + ' as a human',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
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
        const members = await getMembers(ctx);
        assert(
            !members.some(m =>
                isHumanMember(m)
                && (m.idForLink() === aiId
                    || m.idForLink() === serviceId)
            ),
            'an AI or service member reads as a human',
        );
    }),
);

Deno.test(
    'getMembers omits an AI whose membership is removed',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const { db, ctx } = await adminContext();
        const organization = 'AjdvjuECVZEgZoFajaIEkg';
        const aiId = generateIdentifier();
        const etag = await postMember(db, {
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
        const removed = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + organization
                + '/invitations/'
                + membershipNameOf(organization, aiId),
            token: await organizationToken(),
            body: { state: 'removed', at: nowUtc() },
            headers: { 'If-Match': etag },
        }));
        assertStrictEquals(removed.status, 200);
        await removed.body?.cancel();
        const members = await getMembers(ctx);
        assert(
            !members.some(m =>
                isAIMember(m) && m.idForLink() === aiId
            ),
            'a removed AI is not a roster row',
        );
    }),
);

// ── queryMembershipEntities ─────────

// The answer differs by state only if the state reaches
// the server: one Kestrel is seated, the other removed.
Deno.test(
    'queryMembershipEntities sends ?state= and keeps answer'
    + ' order',
    () => withLocalStorageAsync(NULL_STORAGE, async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        const organization = 'AjdvjuECVZEgZoFajaIEkg';
        const typo = generateIdentifier();
        const exact = generateIdentifier();
        const gone = generateIdentifier();
        await seedHumanMember(db, typo, 'Kestral Moss');
        await seedHumanMember(db, exact, 'Kestrel Moss');
        await seedHumanMember(db, gone, 'Kestrel Gone');
        const token = await organizationToken();
        const removed = await handleRequest(
            db, await invitationLatched(db, apiRequest({
                method: 'PUT',
                path: '/organizations/' + organization
                    + '/invitations/'
                    + membershipNameOf(organization, gone),
                token,
                body: { state: 'removed', at: nowUtc() },
            })),
        );
        assertStrictEquals(removed.status, 200);
        await removed.body?.cancel();
        const { ctx, sent } = recordedContext(db, token);
        const idsOf = (
            parts: readonly HttpMessage<MembershipReadEntity>[],
        ) => parts.map((part) => part.body().toValue().id);
        assertEquals(
            idsOf(await queryMembershipEntities(
                ctx, 'kestrel', 'accepted',
            )),
            [
                membershipNameOf(organization, exact),
                membershipNameOf(organization, typo),
            ],
        );
        assertEquals(
            idsOf(await queryMembershipEntities(
                ctx, 'kestrel', 'removed',
            )),
            [membershipNameOf(organization, gone)],
        );
        assertEquals(
            sent.map((row) => [row.method, row.path, row.body]),
            [
                [
                    'QUERY',
                    '/api/organizations/' + organization
                        + '/memberships/',
                    '{"q":"kestrel"}',
                ],
                [
                    'QUERY',
                    '/api/organizations/' + organization
                        + '/memberships/',
                    '{"q":"kestrel"}',
                ],
            ],
        );
    }),
);

Deno.test(
    'memberPiiName reads a name, else Member without PII',
    () => {
        assertStrictEquals(
            memberPiiName({
                present: true, name: 'Ann Lee', email: '',
                phone: '', bio: '',
            }),
            'Ann Lee',
        );
        assertStrictEquals(
            memberPiiName({
                present: true, name: '', email: '', phone: '',
                bio: '',
            }),
            MEMBER_WITHOUT_PII_NAME,
        );
        assertStrictEquals(
            memberPiiName({ present: false }),
            MEMBER_WITHOUT_PII_NAME,
        );
    },
);

Deno.test(
    'humanMemberEmail reads the member PII, else nothing',
    () => {
        assertEquals(
            humanMemberEmail(makeHumanMember('u1', 'A')),
            { present: true, address: 'u1@example.com' },
        );
        assertEquals(
            humanMemberEmail(makeHumanMemberWithoutPii('hw_9')),
            { present: false },
        );
        assertEquals(
            humanMemberEmail(
                makeUnaddressedHumanMember('hw_8', 'Ann Lee'),
            ),
            { present: false },
        );
    },
);

Deno.test(
    'humanMemberEmail reads an empty PII address as none',
    () => {
        const held = makeHumanMember('u1', 'A');
        const member = new HumanMember(
            { id: held.idForLink(), type: 'human' },
            held.profile(),
            { present: true, name: 'A', email: '', phone: '', bio: '' },
            held.membership,
        );
        assertEquals(humanMemberEmail(member), { present: false });
    },
);
