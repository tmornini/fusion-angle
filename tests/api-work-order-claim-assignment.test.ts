import { assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { nowUtc, type Id } from '../shared/types.ts';
import {
    apiRequest,
    invitationLatched,
    messageOfResponse,
    partsOf,
} from './http-fixtures.ts';
import { seedAIMember } from './member-fixtures.ts';
import { seedOrganizationMember } from './root-admin-fixture.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedCreatedWorkOrder } from './work-order-fixtures.ts';

// PUT work-orders/:id/claim asks the one rule
// (shared/step-claimants.ts) of the work order's step,
// judged on the organization's accepted memberships read
// for that claim. A caller it refuses answers 403 and
// nothing lands; the refusal names no one. A claim
// answers 400, 404, 428, 403, 412, then 409.

const WORK_ORDERS = '/organizations/' + STARK_ORGANIZATION
    + '/work-orders/';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = generateIdentifier();
const MEMBER = generateIdentifier();
const GONE = generateIdentifier();
const AI = generateIdentifier();
const CREATE = generateIdentifier();
const WORK = generateIdentifier();
const ELSEWHERE = generateIdentifier();
const ARCHIVE = generateIdentifier();
const UNPLACED = generateIdentifier();
const LOCK_TIMEOUT_SECONDS = 300;
const NOT_ASSIGNED = { error: 'work order is not assigned to you' };

type Step = Record<string, unknown>;

function step(id: Id, memberIds: readonly Id[]): Step {
    return {
        id,
        name: 'Step',
        positionX: 0,
        positionY: 0,
        isCreate: false,
        isArchive: false,
        memberIds,
        attributes: [],
        taskInstructions: '',
    };
}

// Tony is the organization admin. Sarah and a plain member
// are seated, an AI seat beside them, and GONE is a person
// whose membership was removed.
async function world(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedOrganizationMember(db, SARAH);
    await seedOrganizationMember(db, MEMBER);
    await seedOrganizationMember(db, GONE);
    await seedAIMember(db, AI, 'Claude');
    await removed(db, GONE);
    return db;
}

async function removed(db: MemoryDbAdapter, identity: Id) {
    const response = await handleRequest(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + STARK_ORGANIZATION
                + '/invitations/'
                + membershipNameOf(STARK_ORGANIZATION, identity),
            token: await organizationToken(TONY),
            body: { state: 'removed', at: nowUtc() },
        }),
    ));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
}

// A work order born unclaimed at `at`, created by one the
// rule admits there: its path.
async function born(
    db: MemoryDbAdapter,
    creator: Id,
    steps: readonly Step[],
    at: Id,
): Promise<string> {
    const id = generateIdentifier();
    await seedCreatedWorkOrder(db, {
        organization: STARK_ORGANIZATION,
        id,
        fields: {
            flow_graph: {
                name: 'Assignment',
                lockTimeout: LOCK_TIMEOUT_SECONDS,
                nodes: steps,
                edges: [],
            },
            position: 1,
        },
        flowId: generateIdentifier(),
        births: [CREATE, at],
        at: nowUtc(),
        token: await organizationToken(creator),
        claim: 'released',
    });
    return WORK_ORDERS + id;
}

async function headTag(
    db: MemoryDbAdapter,
    path: string,
): Promise<string> {
    const read = await handleRequest(db, apiRequest({
        method: 'GET', path, token: await organizationToken(TONY),
    }));
    assertStrictEquals(read.status, 200);
    await read.body?.cancel();
    const tag = read.headers.get('etag');
    if (tag === null) throw new Error('the head carried no ETag');
    return tag;
}

async function versionTags(
    db: MemoryDbAdapter,
    path: string,
): Promise<string[]> {
    const list = await handleRequest(db, apiRequest({
        method: 'GET',
        path: path + '/versions/',
        token: await organizationToken(TONY),
    }));
    assertStrictEquals(list.status, 200);
    return (await partsOf<Record<string, unknown>>(list))
        .map((part) => part.query('header.etag').toText());
}

function claimBody(): Record<string, unknown> {
    const at = nowUtc();
    return {
        claimEventId: generateIdentifier(),
        claimAt: at,
        expireEventId: generateIdentifier(),
        expireAt: at,
    };
}

async function claimAs(
    db: MemoryDbAdapter,
    path: string,
    who: Id,
    headers: Readonly<Record<string, string>>,
    body: Record<string, unknown>,
): Promise<Response> {
    return await handleRequest(db, apiRequest({
        method: 'PUT',
        path: path + '/claim',
        token: await organizationToken(who),
        body,
        headers,
    }));
}

// A claim latched on the head as read now: its status.
async function claimStatus(
    db: MemoryDbAdapter,
    path: string,
    who: Id,
): Promise<number> {
    const response = await claimAs(
        db, path, who,
        { 'If-Match': await headTag(db, path) }, claimBody(),
    );
    await response.body?.cancel();
    return response.status;
}

async function transitioned(
    db: MemoryDbAdapter,
    path: string,
    who: Id,
    targetState: Id,
): Promise<void> {
    const response = await handleRequest(db, apiRequest({
        method: 'POST',
        path: path + '/transition',
        token: await organizationToken(who),
        headers: { 'If-Match': await headTag(db, path) },
        body: {
            transitionEventId: generateIdentifier(),
            targetState,
            release: null,
            transitionAt: nowUtc(),
        },
    }));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
}

Deno.test('an organization admin is refused at a step listing'
+ ' only Sarah, and nothing lands', async () => {
    const db = await world();
    const path = await born(db, SARAH, [step(WORK, [SARAH])], WORK);
    const tag = await headTag(db, path);
    const versions = (await versionTags(db, path)).length;

    const refused = await claimAs(
        db, path, TONY, { 'If-Match': tag }, claimBody(),
    );

    assertStrictEquals(refused.status, 403);
    assertEquals(await refused.json(), NOT_ASSIGNED);
    assertStrictEquals(await headTag(db, path), tag);
    assertStrictEquals((await versionTags(db, path)).length, versions);
});

Deno.test('a listed member claims', async () => {
    const db = await world();
    const path = await born(db, SARAH, [step(WORK, [SARAH])], WORK);

    assertStrictEquals(await claimStatus(db, path, SARAH), 200);
});

Deno.test('an AI seat named in agentIds claims with its own'
+ ' token', async () => {
    const db = await world();
    const path = await born(db, SARAH, [{
        ...step(WORK, [SARAH]), agentIds: [AI],
    }], WORK);

    assertStrictEquals(await claimStatus(db, path, AI), 200);
});

Deno.test('where the step lists only a removed person, nobody,'
+ ' or a removed person and a current AI seat, an organization'
+ ' admin claims and a member is refused', async () => {
    const db = await world();
    const graphs: readonly Step[] = [
        step(WORK, [GONE]),
        step(WORK, []),
        { ...step(WORK, [GONE]), agentIds: [AI] },
    ];
    for (const listing of graphs) {
        const byAdmin = await born(db, TONY, [listing], WORK);
        assertStrictEquals(await claimStatus(db, byAdmin, TONY), 200);
        const byMember = await born(db, TONY, [listing], WORK);
        assertStrictEquals(
            await claimStatus(db, byMember, MEMBER), 403,
        );
    }
    const third = graphs[2]!;
    const byAI = await born(db, TONY, [third], WORK);
    assertStrictEquals(await claimStatus(db, byAI, AI), 200);
});

Deno.test('a removed person beside a current one keeps the'
+ ' organization admins out', async () => {
    const db = await world();
    const path = await born(
        db, SARAH, [step(WORK, [GONE, SARAH])], WORK,
    );

    assertStrictEquals(await claimStatus(db, path, TONY), 403);
    assertStrictEquals(await claimStatus(db, path, SARAH), 200);
});

Deno.test('at an archive step every claim is refused', async () => {
    const db = await world();
    const path = await born(db, SARAH, [
        step(WORK, [SARAH]),
        { ...step(ARCHIVE, [SARAH]), isArchive: true },
    ], WORK);
    await transitioned(db, path, SARAH, ARCHIVE);

    assertStrictEquals(await claimStatus(db, path, TONY), 403);
    assertStrictEquals(await claimStatus(db, path, SARAH), 403);

    const unlisted = await born(db, SARAH, [
        step(WORK, [SARAH]),
        { ...step(ARCHIVE, []), isArchive: true },
    ], WORK);
    await transitioned(db, unlisted, SARAH, ARCHIVE);
    const refused = await claimAs(
        db, unlisted, TONY,
        { 'If-Match': await headTag(db, unlisted) }, claimBody(),
    );

    assertStrictEquals(refused.status, 403);
    assertEquals(await refused.json(), NOT_ASSIGNED);
});

Deno.test('an organization admin claims an unplaced head',
    async () => {
        const db = await world();
        const steps = [step(WORK, [SARAH])];
        const byAdmin = await born(db, TONY, steps, UNPLACED);
        const byMember = await born(db, TONY, steps, UNPLACED);

        assertStrictEquals(await claimStatus(db, byAdmin, TONY), 200);
        assertStrictEquals(
            await claimStatus(db, byMember, MEMBER), 403,
        );
    });

Deno.test('a refused claim with a stale tag is 403; with no'
+ ' If-Match it is 428', async () => {
    const db = await world();
    const path = await born(db, SARAH, [step(WORK, [SARAH])], WORK);
    const stale = (await versionTags(db, path))[0]!;
    // The tag is stale: a caller the rule admits is 412.
    const listed = await claimAs(
        db, path, SARAH, { 'If-Match': stale }, claimBody(),
    );
    assertStrictEquals(listed.status, 412);
    await listed.body?.cancel();

    const staleTag = await claimAs(
        db, path, TONY, { 'If-Match': stale }, claimBody(),
    );
    const noTag = await claimAs(db, path, TONY, {}, claimBody());

    assertStrictEquals(staleTag.status, 403);
    assertEquals(await staleTag.json(), NOT_ASSIGNED);
    assertStrictEquals(noTag.status, 428);
    await noTag.body?.cancel();
});

Deno.test('a refused claim naming two entity-tags is 403; a'
+ ' listed one is 412', async () => {
    const db = await world();
    const path = await born(db, SARAH, [step(WORK, [SARAH])], WORK);
    const twoTags = {
        'If-Match': await headTag(db, path) + ', '
            + (await versionTags(db, path))[0]!,
    };
    const listed = await claimAs(db, path, SARAH, twoTags, claimBody());
    assertStrictEquals(listed.status, 412);
    await listed.body?.cancel();

    const refused = await claimAs(db, path, TONY, twoTags, claimBody());

    assertStrictEquals(refused.status, 403);
    assertEquals(await refused.json(), NOT_ASSIGNED);
});

Deno.test('a removed member whose token is still valid is'
+ ' refused', async () => {
    const db = await world();
    const path = await born(db, SARAH, [step(WORK, [SARAH])], WORK);
    const token = await organizationToken(SARAH);
    await removed(db, SARAH);

    const refused = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: path + '/claim',
        token,
        headers: { 'If-Match': await headTag(db, path) },
        body: claimBody(),
    }));

    assertStrictEquals(refused.status, 403);
    assertEquals(await refused.json(), NOT_ASSIGNED);
});

Deno.test('a holder moved onto a step that does not list them'
+ ' is refused when they resend their claim', async () => {
    const db = await world();
    const path = await born(db, SARAH, [
        step(WORK, [SARAH]), step(ELSEWHERE, [MEMBER]),
    ], WORK);
    const claim = claimBody();
    const held = await claimAs(
        db, path, SARAH,
        { 'If-Match': await headTag(db, path) }, claim,
    );
    assertStrictEquals(held.status, 200);
    await held.body?.cancel();
    await transitioned(db, path, SARAH, ELSEWHERE);
    const versions = (await versionTags(db, path)).length;

    const resent = await claimAs(
        db, path, SARAH,
        { 'If-Match': await headTag(db, path) }, claim,
    );

    assertStrictEquals(resent.status, 403);
    assertEquals(await resent.json(), NOT_ASSIGNED);
    assertStrictEquals((await versionTags(db, path)).length, versions);
});

Deno.test('work under a lapsed claim at a step that lists me is'
+ ' mine to claim', async () => {
    const db = await world();
    const path = await born(
        db, SARAH, [step(WORK, [MEMBER, SARAH])], WORK,
    );
    const lapsed = await claimAs(
        db, path, MEMBER,
        { 'If-Match': await headTag(db, path) },
        { ...claimBody(), expires_at: '2020-01-01T00:00:00.000000Z' },
    );
    assertStrictEquals(lapsed.status, 200);
    await lapsed.body?.cancel();

    const claimed = await claimAs(
        db, path, SARAH,
        { 'If-Match': await headTag(db, path) }, claimBody(),
    );

    assertStrictEquals(claimed.status, 200);
    const version = (await messageOfResponse(claimed))
        .body().toValue() as { events: { state: string }[] };
    assertEquals(
        version.events.map((event) => event.state),
        ['claim_expired', 'claimed'],
    );
});
