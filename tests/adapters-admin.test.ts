import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    type RequestContext,
    organizationItem,
} from '../client/request-context.ts';
import {
    inPageContext,
    recordedContext,
} from './in-page-facade.ts';
import { organizationToken } from './token-fixtures.ts';
import { handleRequest } from '../api/api.ts';
import { apiRequest } from './http-fixtures.ts';
import { adminContext } from './context-fixtures.ts';
import {
    getOrganizationEntity,
    getOrganizationSeats,
    getOrganizationStats,
    putOrganizationGeneralInfo,
} from '../client/admin.ts';
import { getOrganization } from '../web-app/app/organization-view.ts';
import { getIdeaEntity, putIdea } from '../client/ideas.ts';
import {
    getProjectEntity,
    putProject,
} from '../client/projects.ts';
import {
    nowUtc,
    type ProjectEntity, type IdeaEntity,
    type IdeaState,
    type ProjectState,
} from '../shared/types.ts';
import {
    firstProviderModel,
    seedHumanMember,
} from './member-fixtures.ts';
import {
    seedAdminSchema,
    organizationRow,
} from './test-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    postMembershipRemoval,
    getHumanMember,
} from '../client/members.ts';
import { seedSeat } from './root-admin-fixture.ts';

function buildProject(
    id: string,
): Omit<ProjectEntity, 'id' | 'state'> {
    return {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        title: 'P-' + id,
        description: 'desc',
        progress: 25,
        start_date: '2026-01-01',
        target_end_date: '2026-12-31',
        estimated_cost: 1000,
        actual_cost: 100,
        position: 1,
    };
}

function buildIdea(
    id: string,
): Omit<IdeaEntity, 'id' | 'state'> {
    return {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        title: 'I-' + id,
        position: 1,
        problem_statement: 'p',
        target_users: 't',
        proposed_solution: 's',
        expected_outcome: 'o',
        success_metrics: 'm',
    };
}

// Seeds a project through the SAME document PUT the live route
// uses (an unlatched PUT of a fresh id: putProject latches the
// head it replaces), so a message pair exists at this project's
// document — required for the flipped GET projects route
// (Phase 3 Task 6), which getProjects (getOrganizationStats'
// project count) reads, to derive it. A fixed historical
// stateAt (matching the old seedProject idiom this replaces)
// mirrors seedIdea below.
async function seedProject(
    ctx: RequestContext,
    id: string, state: ProjectState,
): Promise<void> {
    const { organization_id: _organizationId, ...entity } =
        buildProject(id);
    await ctx.PUT(organizationItem(ctx, 'projects', id), {
        ...entity,
        state,
    });
}

// Seeds an idea through the SAME document PUT the live route
// uses (postIdeaCreation's unlatched PUT of a fresh id) and
// its submission through the live
// submissions PUT, so both message pairs exist — required for
// the flipped GET ideas / GET organizations/:id/ideas/:id/submissions routes
// (Phase 2 Task 5), which getIdeas (getOrganizationStats' idea
// count) reads, to derive them. A fixed historical stateAt
// (matching the old seedIdeaState idiom this replaces) rather
// than postIdeaCreation's nowUtc(): the 'reflects latest state
// event' test posts a LATER raw transition at a fixed 2026-01-02
// instant, which a real-clock genesis timestamp would outrank.
async function seedIdea(
    ctx: RequestContext,
    id: string, state: IdeaState,
    submitter: string,
): Promise<void> {
    const { organization_id: _organizationId, ...entity } =
        buildIdea(id);
    await ctx.PUT('organizations/AjdvjuECVZEgZoFajaIEkg/ideas/' + id, {
        ...entity,
        state,
    });
    await ctx.PUT('organizations/AjdvjuECVZEgZoFajaIEkg/ideas/' + id
        + '/submissions/' + generateIdentifier(), {
        idea_id: id,
        member_id: submitter,
        at: '2026-04-01T00:00:00.000000Z',
    });
}

async function seedMember(
    db: MemoryDbAdapter,
    id: string,
): Promise<void> {
    await seedHumanMember(
        db, id, 'Member ' + id,
    );
}

Deno.test(
    'getOrganizationStats counts projects that'
    + ' are not deleted or declined',
    async () => {
        const { ctx } = await adminContext();
        await seedProject(ctx, generateIdentifier(), 'submitted');
        await seedProject(
            ctx, generateIdentifier(), 'under_review',
        );
        await seedProject(ctx, generateIdentifier(), 'approved');
        await seedProject(ctx, generateIdentifier(), 'archived');
        await seedProject(ctx, generateIdentifier(), 'declined');
        await seedProject(ctx, generateIdentifier(), 'deleted');
        const stats =
            await getOrganizationStats(ctx);
        assertStrictEquals(stats.projectsCurrent, 4);
    },
);

Deno.test(
    'getOrganizationStats counts ideas that are'
    + ' not archived or deleted',
    async () => {
        const { db, ctx } = await adminContext();
        const submitter = generateIdentifier();
        await seedMember(db, submitter);
        await seedIdea(
            ctx, generateIdentifier(), 'active', submitter,
        );
        await seedIdea(
            ctx, generateIdentifier(), 'in_review', submitter,
        );
        await seedIdea(
            ctx, generateIdentifier(), 'approved', submitter,
        );
        await seedIdea(
            ctx, generateIdentifier(), 'promoted', submitter,
        );
        await seedIdea(
            ctx, generateIdentifier(), 'archived', submitter,
        );
        await seedIdea(
            ctx, generateIdentifier(), 'deleted', submitter,
        );
        const stats =
            await getOrganizationStats(ctx);
        assertStrictEquals(stats.ideasCurrent, 4);
    },
);

Deno.test(
    'getOrganizationStats counts only active'
    + ' human members',
    async () => {
        const { db, ctx } = await adminContext();
        await seedMember(db, generateIdentifier());
        await seedMember(db, generateIdentifier());
        await seedMember(db, generateIdentifier());
        await seedMember(db, generateIdentifier());
        const stats =
            await getOrganizationStats(ctx);
        assertStrictEquals(stats.activePeopleCount, 5);
    },
);

Deno.test(
    'getOrganizationStats reflects latest state'
    + ' event when entities transition',
    async () => {
        const { db, ctx } = await adminContext();
        const submitter = generateIdentifier();
        const projectId = generateIdentifier();
        const ideaId = generateIdentifier();
        await seedMember(db, submitter);
        await seedProject(ctx, projectId, 'approved');
        await seedIdea(
            ctx, ideaId, 'active', submitter,
        );
        let stats =
            await getOrganizationStats(ctx);
        assertStrictEquals(stats.projectsCurrent, 1);
        assertStrictEquals(stats.ideasCurrent, 1);
        assertStrictEquals(stats.activePeopleCount, 2);

        const { organization_id: _projectOrganizationId, ...pFields } =
            buildProject(projectId);
        await putProject(ctx, await getProjectEntity(ctx, projectId), {
            ...pFields,
            state: 'declined',
        });
        const { organization_id: _ideaOrganizationId, ...iFields } =
            buildIdea(ideaId);
        await putIdea(ctx, await getIdeaEntity(ctx, ideaId), {
            ...iFields,
            state: 'archived',
        });
        stats = await getOrganizationStats(ctx);
        assertStrictEquals(stats.projectsCurrent, 0);
        assertStrictEquals(stats.ideasCurrent, 0);
        assertStrictEquals(stats.activePeopleCount, 2);
    },
);

Deno.test(
    'getOrganization derives seat usage from the'
    + ' memberships ledger',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        // The flipped GET organizations/:id (Phase 12 Task 5)
        // derives from the ledger, so the row needs a message
        // pair — a raw db.organizations.put would be invisible.
        await ctx.PUT('organizations/AjdvjuECVZEgZoFajaIEkg'
            , organizationRow('Acme'),
            [await getOrganizationEntity(ctx)]);
        const { seedSeat } = await import(
            './root-admin-fixture.ts'
        );
        await seedSeat(
            db, 'AjdvjuECVZEgZoFajaIEkg',
            generateIdentifier(), 'member',
        );
        const organization = await getOrganization(ctx);
        assertStrictEquals(organization.usedSeats(), 2);
    },
);

Deno.test(
    'putOrganizationGeneralInfo latches the held organization',
    async () => {
        const { db } = await adminContext();
        const { ctx, sent } = recordedContext(
            db, await organizationToken(),
        );
        const held = await getOrganizationEntity(ctx);
        sent.length = 0;
        const saved = await putOrganizationGeneralInfo(
            ctx, held, { name: 'Renamed', domain: 'renamed.test' },
        );
        await putOrganizationGeneralInfo(
            ctx, saved, { name: 'Again', domain: 'renamed.test' },
        );
        assertEquals(sent.map((r) => [r.method, r.ifMatch]), [
            ['PUT', held.query('header.etag').toText()],
            ['PUT', saved.query('header.etag').toText()],
        ]);
    },
);

// G9: the organization page counts ideas through getIdeas,
// so a submitter who left took the whole page down.
Deno.test(
    'getOrganizationStats counts an idea whose submitter'
    + ' left (G9)',
    async () => {
        const { db, ctx } = await adminContext();
        const leaverId = generateIdentifier();
        await seedMember(db, leaverId);
        await seedIdea(
            ctx, generateIdentifier(), 'active', leaverId,
        );
        const leaver = await getHumanMember(ctx, leaverId);
        assert(leaver !== null);
        await postMembershipRemoval(ctx, leaver.member);
        const stats = await getOrganizationStats(ctx);
        assertStrictEquals(stats.ideasCurrent, 1);
        assertStrictEquals(stats.activePeopleCount, 1);
    },
);

Deno.test('getOrganizationSeats lists the seats in grant order',
async () => {
    const { db, ctx } = await adminContext();
    const later = generateIdentifier();
    const earlier = generateIdentifier();
    await seedSeat(
        db, 'AjdvjuECVZEgZoFajaIEkg', later, 'member',
        '2026-01-02T00:00:00.000000Z',
    );
    await seedSeat(
        db, 'AjdvjuECVZEgZoFajaIEkg', earlier, 'member',
        '2026-01-01T00:00:00.000000Z',
    );
    assertEquals(
        (await getOrganizationSeats(ctx))
            .map((seat) => seat.body().toValue().identity_id)
            .filter((id) => id === earlier || id === later),
        [earlier, later],
    );
});

async function postMember(
    db: MemoryDbAdapter,
    body: Record<string, unknown>,
): Promise<void> {
    const response = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/memberships/',
        token: await organizationToken(),
        body,
    }));
    assertStrictEquals(response.status, 201);
    await response.body?.cancel();
}

Deno.test('activePeopleCount counts people only', async () => {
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
    const stats = await getOrganizationStats(
        ctx, getOrganizationSeats(ctx),
    );
    assertStrictEquals(stats.activePeopleCount, 1);
});

// The organization page reads its seats once and hands
// them to both derivations: an AI or service member uses
// a seat, and is no person.
Deno.test('usedSeats counts every member kind', async () => {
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
    const seatsP = getOrganizationSeats(ctx);
    const [organization, stats] = await Promise.all([
        getOrganization(ctx, seatsP),
        getOrganizationStats(ctx, seatsP),
    ]);
    assertStrictEquals(organization.usedSeats(), 3);
    assertStrictEquals(stats.activePeopleCount, 1);
});
