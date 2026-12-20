import {
    assert,
    assertEquals,
    assertMatch,
    assertNotEquals,
    assertStrictEquals,
} from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { postBootstrap } from '../api/mock-data.ts';
import { handleRequest } from '../api/api.ts';
import {
    buildLeadToCloseWorkload,
} from '../api/mock-data/lead-to-close-flow.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { nowUtc } from '../shared/types.ts';
import {
    apiRequest, messageOfResponse,
} from './http-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { getWorkOrderEvents } from
    './fixtures/work-order-events.ts';
import {
    seededMockDb, sharedMockDb, testHashPassword,
} from './mock-seed.ts';
import { requestHashOfStored } from './ledger-row.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { buildIdeas } from '../api/mock-data/ideas.ts';
import { buildAiMembers } from '../api/mock-data/ai-members.ts';
import { OBJECTIVE_SEEDS } from '../api/mock-data/objectives.ts';
import {
    customerProfileRecordId,
    buildRecordAttributes,
} from '../api/mock-data/records.ts';
import {
    buildWorkOrders,
    buildFlowWorkOrderJoins,
    buildWorkOrderStateEvents,
} from '../api/mock-data/work-orders.ts';
import {
    mockFlowRecords,
    mockStateFieldValues,
    buildScoreSeedProjects,
    workOrderClaimEventId,
    ORGANIZATION_TWO_OBJECTIVE,
    bootstrapCurrentMemberPiiBody,
    formMockDataMessagePairs,
    humanMemberPiiSeedBody,
} from '../api/mock-data/seed-message-pairs.ts';
import { membershipProfilePathOf } from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    humanMemberPoolsByOrganization,
    now,
    seedIdentifier,
} from '../api/mock-data/seed-kit.ts';
import {
    buildMembers,
    buildUnaffiliatedIdentity,
} from '../api/mock-data/members.ts';
import { buildSeedScoreRows } from '../api/mock-data/scores.ts';
import {
    STARK_ORGANIZATION,
    ORGANIZATION_TWO,
    MOCK_SEED_TIMESTAMP,
} from '../api/mock-data/seed-constants.ts';
import { SYSTEM_MEMBER_ID } from '../shared/types.ts';
import {
    membershipNameOf,
    parsedMembershipName,
} from '../shared/membership-name.ts';
import { deriveOrganization } from
    '../api/derive-organizations.ts';
import { HttpMessage } from
    '../shared/http-message/http-message.ts';

function messagePairJsonOf(message: string): {
    readonly body: Record<string, unknown>;
} {
    const body = HttpMessage.fromWire(message).body();
    return {
        body: body.exists()
            ? JSON.parse(body.toText()) as
                Record<string, unknown>
            : {},
    };
}

// Task 4: the seed's pair-wired op-invocations (human-members,
// ideas, idea-submissions, flows, ai-members, records,
// objectives, memberships, members) each form a message pair in
// pass 1, before the seed's one transaction opens — see
// api/mock-data/seed-message-pairs.ts. This is the
// DETERMINISTIC coverage the fingerprint test excludes for the
// two message tables (mock-data-fingerprint.test.ts).

// The exact op-invocation count postMockDataLoad drives through
// a pair-capable op: 33 human-member pairs (Phase 8 Task 4's
// create-time bundle: 11 human-members, each an
// operation/member-document/detail-document triple — the
// objectives-family 1+1+1 precedent generalized to the roster —
// 11 ops + 11 member documents + 11 detail documents) +
// 12 AI-member pairs (4 AI members, each forming its
// organizations/:id/ai-agents/:id document, its `service`
// identities/:id document, and its accepted Stark membership) +
// 12 human membership documents (eleven humans; the current
// identity is a member of both organizations), each a
// membership PUT that also lands its seat sibling +
// 11 ideas +
// 2 organizations documents (Phase 12 Task 3: the tenant root's
// own family onboards — Stark Industries + Wayne Enterprises,
// each forming its OWN organizations/:id document message pair;
// Phase Final Task 2 strips the organizations ROW half — pairs
// alone remain) +
// 11 idea-submissions (Phase 2 Task 4b: one per seeded idea,
// closing the prior seed-only gap) + 17 projects (16 Stark +
// seed-project-org2, Phase 3 Task 3) + 13 flow-family pairs
// (flows: 4 creates × 3 + 1 document = 13 flow-family pairs —
// Task 5's operation/document/join triple per create, plus
// Task 6's seed-flow-org2 genesis document) +
// 18 records-family (Phase 6 Task 4's bundle synthesis, the
// migration's first VARIABLE-cardinality one: 2 operations + 2
// documents + 14 attribute documents — one attribute-PUT
// invocation per seeded attribute, generalized from flows'
// fixed 1+1+1 to 1+1+N; every seeded attribute is genesis, so
// no attribute-DELETE invocation exists in the seed) +
// 3 flow-record joins (Phase 6 Task 5: the ONE genuine seed
// gap this migration found — the 3 seeded flow_records rows
// formed zero pairs before, one join pair per binding now,
// closed through postFlowRecordDocumentOp) +
// 15 objectives-family (5 ops + 5 documents + 5 revisions —
// Phase 7 Task 3's fixed 1+1+1 bundle synthesis, the flows
// precedent, over the same 4 STARK + seed-objective-org2 set;
// states-document retirement rides the genesis state on those
// same create/document bodies — pair COUNT unchanged)
// + 145 work-order creates (each its received POST, the work
// order's first version, and its flow join) + 49
// baseline documents + 704 actual documents (Phase 7 Task 5:
// the scores half of the Phase 0 seed deferral closes — one
// document message pair per seeded baseline/actual-score
// row, closed through
// postBaselineScoreDocumentOp / postActualScoreDocumentOp) +
// 11 identity_pii document message pairs (Phase 10 Task 2's
// intake decomposition: each seeded human's PUT
// identities/:id/pii, formerly folded into the human-members
// create body, now its own document, closed through
// postIdentityPiiDocumentOp) +
// 11 identities-document message pairs (Phase 10 Task 5: each
// seeded human-member create ALSO forms its own identities/:id
// document message pair — the create-time bundle widens from a
// triple to a quadruple for human members only) + 1
// identities-document message pair (the system member's
// `service` identity, a standalone invocation with no
// membership and no credential; each AI's identity counts
// with its AI-member pairs above) + 12 identity-credential
// document message pairs (Phase 10 Task 6: 12 human password
// credentials, one
// identities/:id/credentials/:cid pair per row — formed by
// formSeedCredentialMessagePairs from the hashes
// hashSeedCredentials (api/mock-data.ts) computes first,
// before pass 1) + 0 role-grant document message
// pairs (retired: membership type carries privilege; mint
// bakes claims) + 1190 trace pairs (887 events less each
// work order's two births and WO01's two value-bearing
// events, each its received POST and the work order's
// version) +
// 10 WO-instance chain pairs (the PATCH create's PATCH and
// PUT, the binding's PUT and the work order's version, and
// Review and Complete, each a POST with the work order's
// version and the instance revision) + 20 waiting-work-order
// pairs (the five work orders left waiting at a step that
// takes values, each its instance's PATCH create, a PATCH
// and a PUT, and its binding, a PUT and the work order's
// version) + 11 identity-default-
// organization pairs (Phase 11 Task 8: one event-append pair
// per seeded human member at its identity-keyed
// /identities/:id/default-organization/ document; Phase Final
// Task 2
// strips the identity_default_organizations ROW half — pairs
// alone remain) + 1 gate-violation work order's Capture
// step (R1-FIX-A re-home)
// Task 55 retires leftover members / memberships /
// ai-members / human-members seed pairs. + 2
// unaffiliated-identity documents (identities/:id +
// identities/:id/pii for the zero-membership identity —
// no membership, no default-organization pair) + 2
// invitation pairs (the seeded pending Stark
// invitation's operation + document, granted by
// postSeedInvitation) + 12 membership profiles
// (one per accepted human seat: ten members, and the
// organization admin at both organizations) + 12 member PII
// (one per accepted human seat, beside its profile) + 1
// member PII, the seeded invitation's sibling. Measure
// after seed — do not invent. Bootstrap absolute is 10.
const EXPECTED_MESSAGE_PAIR_COUNT = 2598;

Deno.test('a mock-data seed populates pairs',
async () => {
    const db = await sharedMockDb();
    const messagePairs = await db.messagePairs.getAll();
    assert(messagePairs.length > 0);
});

Deno.test('the mock-data seed forms exactly the traced'
+ ' op-invocation count', async () => {
    const db = await sharedMockDb();
    const messagePairs = await db.messagePairs.getAll();
    assertStrictEquals(
        messagePairs.length, EXPECTED_MESSAGE_PAIR_COUNT,
    );
});

Deno.test('every seeded pair salts its empty request, so no'
+ ' two request hashes collide', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const distinctHashes = new Set(
        requests.map(r => r.request_hash),
    );
    // Every seeded request is empty, so each request hash is
    // told apart by its row's 16-byte salt alone.
    assertStrictEquals(distinctHashes.size, requests.length);
});

Deno.test('a seeded idea create pair sits at its entity document',
async () => {
    const db = await sharedMockDb();
    const firstIdea = buildIdeas()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === firstIdea.id,
    );
    assert(row, 'no request row for the seeded idea');
    assertStrictEquals(row!.path
        , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/');
});

Deno.test('a seeded organizations pair sits at the global'
+ ' (non-org-nested) document, its actor is the system member,'
+ ' and its stored body\'s fields equal the derived'
+ ' organization exactly (Phase Final Task 2: organizations'
+ ' ROW half stripped — message-plane truth)',
async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path === '/organizations/'
            && r.name === STARK_ORGANIZATION,
    );
    assert(row, 'no request row for the seeded organization');
    assertStrictEquals(row!.requester_identity_id, SYSTEM_MEMBER_ID);
    const derived = await deriveOrganization(
        db, STARK_ORGANIZATION,
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(embedded.body, {
        id: STARK_ORGANIZATION,
        name: derived.name,
        domain: derived.domain,
        next_billing: derived.next_billing,
        seats: derived.seats,
        projects_limit: derived.projects_limit,
        ideas_limit: derived.ideas_limit,
    });
    // Phase Final Stage B: organizations table retired.
});

Deno.test('a seeded person identity pair sits at the global'
+ ' identities document', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path === '/identities/'
            && r.name === 'XXZruirZyAOoRpNxaDnpSA',
    );
    assert(row, 'no request row for the current identity');
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertStrictEquals(embedded.body['kind'], 'person');
});

Deno.test('a seeded human member\'s PII intake pair sits at its own'
+ ' identities/:id/ document named pii, its body carrying the'
+ ' four PII keys (Phase 10 Task 2\'s intake decomposition)',
async () => {
    const db = await sharedMockDb();
    const firstMember = buildMembers()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path === '/identities/' + firstMember.id + '/'
            && r.name === 'pii',
    );
    assert(row, 'no request row for the seeded PII intake');
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['bio', 'email', 'id', 'name', 'phone'],
    );
});

Deno.test('a seeded human member\'s identities-document message pair'
+ ' sits at the shared identities/:id document, its body carrying'
+ ' `kind` alone (Phase 10 Task 5)', async () => {
    const db = await sharedMockDb();
    const firstMember = buildMembers()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path === '/identities/'
            && r.name === firstMember.id,
    );
    assert(
        row, 'no request row for the seeded identities document',
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertStrictEquals(embedded.body['kind'], 'person');
    assertStrictEquals('title' in embedded.body, false);
});

Deno.test('a seeded flow create pair sits at its org-nested'
+ ' entity document', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === 'esKujtyQFYUJaVSXWwavzA',
    );
    assert(row, 'no request row for the seeded flow');
    assertStrictEquals(row!.path
        , '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/');
});

Deno.test('a seeded AI agent pair sits at its organization\'s'
+ ' ai-agents document', async () => {
    const db = await sharedMockDb();
    const firstAgent = buildAiMembers()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === firstAgent.id
            && r.path === '/organizations/' + STARK_ORGANIZATION
                + '/ai-agents/',
    );
    assert(row, 'no request row for the seeded agent');
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['description', 'id', 'model', 'name', 'skill_focus'],
    );
});

Deno.test('each seeded AI is a service identity with an'
+ ' accepted Stark membership', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    for (const m of buildAiMembers()) {
        const identity = requests.find(
            r => r.path === '/identities/' && r.name === m.id,
        );
        assert(identity, 'no identity pair for ' + m.id);
        assertEquals(
            messagePairJsonOf(identity.response).body,
            { id: m.id, kind: 'service' },
        );
        const membership = requests.find(
            r => r.path === '/invitations/'
                && r.name === membershipNameOf(
                    STARK_ORGANIZATION, m.id,
                ),
        );
        assert(membership, 'no Stark membership for ' + m.id);
        const membershipBody = messagePairJsonOf(
            membership.response,
        ).body;
        assertStrictEquals(membershipBody['type'], 'member');
        assertStrictEquals(
            membershipBody['state'], 'accepted',
        );
        assertStrictEquals(
            requests.find(
                r => r.path === '/invitations/'
                    && r.name === membershipNameOf(
                        ORGANIZATION_TWO, m.id,
                    ),
            ),
            undefined,
        );
    }
});

Deno.test('a seeded membership sits at invitations'
+ ' and no seat path exists', async () => {
    const db = await sharedMockDb();
    const firstMember = buildMembers()[0]!;
    const requests = await db.messagePairs.getAll();
    const seat = requests.find(
        r => r.name === firstMember.id
            && r.path
                === '/organizations/'
                + STARK_ORGANIZATION
                + '/members/',
    );
    assertStrictEquals(seat, undefined);
    const membershipName = membershipNameOf(
        STARK_ORGANIZATION, firstMember.id,
    );
    const membership = requests.find(
        (row) => row.path === '/invitations/'
            && row.name === membershipName,
    );
    assert(
        membership,
        'no membership row for the seeded member',
    );
    const membershipBody = messagePairJsonOf(
        membership.response,
    );
    assertEquals(
        Object.keys(membershipBody.body).sort(),
        [
            'at', 'id', 'identity_id', 'organization_id',
            'state', 'type',
        ],
    );
    assertStrictEquals(
        membershipBody.body['state'], 'accepted',
    );
});

// The pairs named `profile` beside the memberships.
function profilePairsOf<T extends {
    readonly path: string;
    readonly name: string;
}>(pairs: readonly T[]): T[] {
    return pairs.filter(
        r => r.path.startsWith('/invitations/')
            && r.name === 'profile',
    );
}

Deno.test('every accepted human seat has one profile',
async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const people = new Set(
        requests
            .filter(r => r.path === '/identities/'
                && messagePairJsonOf(r.response).body['kind']
                    === 'person')
            .map(r => r.name),
    );
    const humanSeats = new Set(
        requests
            .filter(r => r.path === '/invitations/')
            .map(r => messagePairJsonOf(r.response).body)
            .filter(body => body['state'] === 'accepted'
                && people.has(String(body['identity_id'])))
            .map(body => String(body['id'])),
    );
    assertStrictEquals(humanSeats.size, 12);
    const profiles = profilePairsOf(requests);
    assertEquals(
        profiles.map(r => r.path).sort(),
        [...humanSeats].map(name => '/invitations/' + name + '/')
            .sort(),
    );
    const members = new Map(buildMembers().map(m => [m.id, m]));
    for (const row of profiles) {
        const body = messagePairJsonOf(row.response).body;
        const name = row.path.slice(
            '/invitations/'.length, -'/'.length,
        );
        assertStrictEquals(body['id'], name);
        const member = members.get(name.split(':')[1]!);
        assert(member, 'no seeded member seated at ' + name);
        assertEquals(
            {
                department: body['department'],
                strengths: body['strengths'],
            },
            {
                department: member.department,
                strengths: member.strengths,
            },
        );
        if (member.id !== 'XXZruirZyAOoRpNxaDnpSA') {
            assertStrictEquals(body['title'], member.title);
        }
    }
});

Deno.test("the organization admin's two profiles differ",
async () => {
    const db = await sharedMockDb();
    const titles = new Map(
        profilePairsOf(await db.messagePairs.getAll()).map(r => [
            r.path,
            messagePairJsonOf(r.response).body['title'],
        ]),
    );
    assertStrictEquals(
        titles.get('/invitations/' + membershipNameOf(
            STARK_ORGANIZATION, 'XXZruirZyAOoRpNxaDnpSA',
        ) + '/'),
        'Chief Executive Officer',
    );
    assertStrictEquals(
        titles.get('/invitations/' + membershipNameOf(
            ORGANIZATION_TWO, 'XXZruirZyAOoRpNxaDnpSA',
        ) + '/'),
        'Contractor',
    );
});

// The profile lives beside each membership; the identity is
// its kind alone, in either seed.
Deno.test('no seeded identity carries a profile key',
async () => {
    const bootstrap = memoryDbAdapter();
    await postBootstrap(bootstrap, {
        hashPassword: testHashPassword,
    });
    const identities = [
        ...await (await sharedMockDb()).messagePairs.getAll(),
        ...await bootstrap.messagePairs.getAll(),
    ].filter(r => r.path === '/identities/');
    assert(identities.length > 0, 'no seeded identity pair');
    for (const row of identities) {
        const body = messagePairJsonOf(row.response).body;
        assertEquals(
            ['title', 'department', 'strengths']
                .filter(key => key in body),
            [],
            row.name,
        );
    }
});

Deno.test('every seeded profile holds its id, title,'
+ ' department, and strengths alone', async () => {
    const bootstrap = memoryDbAdapter();
    await postBootstrap(bootstrap, {
        hashPassword: testHashPassword,
    });
    const seeds = [
        profilePairsOf(
            await (await sharedMockDb()).messagePairs.getAll(),
        ),
        profilePairsOf(await bootstrap.messagePairs.getAll()),
    ];
    for (const profiles of seeds) {
        assert(profiles.length > 0, 'no seeded profile pair');
        for (const row of profiles) {
            const body = messagePairJsonOf(row.response).body;
            assertEquals(
                Object.keys(body).sort(),
                ['department', 'id', 'strengths', 'title'],
                row.path,
            );
        }
    }
});

// The names of the accepted seats whose identity is a
// person.
function acceptedHumanSeatsOf(pairs: readonly {
    readonly path: string;
    readonly name: string;
    readonly response: string;
}[]): string[] {
    const people = new Set(
        pairs
            .filter(r => r.path === '/identities/'
                && messagePairJsonOf(r.response).body['kind']
                    === 'person')
            .map(r => r.name),
    );
    return pairs
        .filter(r => r.path === '/invitations/')
        .map(r => messagePairJsonOf(r.response).body)
        .filter(body => body['state'] === 'accepted'
            && people.has(String(body['identity_id'])))
        .map(body => String(body['id']));
}

Deno.test("every seeded human seat holds one member PII, its"
+ " person's", async () => {
    const requests =
        await (await sharedMockDb()).messagePairs.getAll();
    const seats = acceptedHumanSeatsOf(requests);
    assertStrictEquals(seats.length, 12);
    const members = new Map(buildMembers().map(m => [m.id, m]));
    const ORGANIZATION_ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
    const bodyAt = (seat: string): Record<string, unknown> => {
        const atSeat = requests.filter(
            r => r.path === membershipProfilePathOf(seat)
                && r.name === 'pii',
        );
        assertStrictEquals(atSeat.length, 1, seat);
        return messagePairJsonOf(atSeat[0]!.response).body;
    };
    for (const seat of seats) {
        const atSeat = requests.filter(
            r => r.path === membershipProfilePathOf(seat)
                && r.name === 'pii',
        );
        assertStrictEquals(atSeat.length, 1, seat);
        const body = messagePairJsonOf(atSeat[0]!.response).body;
        assertEquals(
            Object.keys(body).sort(),
            ['bio', 'email', 'name', 'phone'],
            seat,
        );
        const member = members.get(
            parsedMembershipName(seat)!.identityId,
        );
        assert(member, 'no seeded member seated at ' + seat);
        if (member.id !== ORGANIZATION_ADMIN) {
            assertEquals(body, humanMemberPiiSeedBody(member), seat);
        }
    }
    const atStark = bodyAt(
        membershipNameOf(STARK_ORGANIZATION, ORGANIZATION_ADMIN),
    );
    const atOrganizationTwo = bodyAt(
        membershipNameOf(ORGANIZATION_TWO, ORGANIZATION_ADMIN),
    );
    assertStrictEquals(atStark['name'], atOrganizationTwo['name']);
    assertNotEquals(atStark['phone'], atOrganizationTwo['phone']);
    assertNotEquals(atStark['bio'], atOrganizationTwo['bio']);
});

Deno.test('the seeded invitation holds the pending-era member PII',
async () => {
    const invitee = buildUnaffiliatedIdentity();
    const seat = membershipNameOf(STARK_ORGANIZATION, invitee.id);
    const atSeat = (await (await sharedMockDb()).messagePairs.getAll())
        .filter(r => r.path === membershipProfilePathOf(seat)
            && r.name === 'pii');
    assertStrictEquals(atSeat.length, 1);
    assertStrictEquals(atSeat[0]!.method, 'PUT');
    assertEquals(
        messagePairJsonOf(atSeat[0]!.response).body,
        { name: '', email: invitee.email, phone: '', bio: '' },
    );
});

Deno.test('of the seeded member PII only the seeded invitation\'s'
+ ' holds an empty name', async () => {
    const invitee = buildUnaffiliatedIdentity();
    const nameless = (await (await sharedMockDb()).messagePairs.getAll())
        .filter(r => r.path.startsWith('/invitations/')
            && r.name === 'pii'
            && messagePairJsonOf(r.response).body['name'] === '')
        .map(r => r.path);
    assertEquals(nameless, [membershipProfilePathOf(
        membershipNameOf(STARK_ORGANIZATION, invitee.id),
    )]);
});

Deno.test("each seeded member PII pair's event names nobody",
async () => {
    const seats = acceptedHumanSeatsOf(
        await (await sharedMockDb()).messagePairs.getAll(),
    );
    const paths = new Set(seats.map(membershipProfilePathOf));
    const formed = [
        ...(await formMockDataMessagePairs(nowUtc())).values(),
    ].filter(pair => paths.has(pair.path) && pair.name === 'pii');
    assertStrictEquals(formed.length, 12);
    for (const pair of formed) {
        assertEquals(pair.event, EVENT_FOR_NOBODY, pair.path);
    }
});

Deno.test('a seeded default-organization pair sits at its'
+ ' identity-keyed document, its body carrying'
+ ' organization_id',
async () => {
    const db = await sharedMockDb();
    const firstMember = buildMembers()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path
            === '/identities/' + firstMember.id
                + '/default-organization/',
    );
    assert(
        row,
        'no request row for the seeded'
            + ' default-organization document',
    );
    assertStrictEquals(row!.name, '');
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['id', 'organization_id'],
    );
});

Deno.test('a seeded record create pair sits at its org-nested'
+ ' entity document', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === customerProfileRecordId,
    );
    assert(row, 'no request row for the seeded record');
    // Task 4: wire family `records` stores at record-types.
    assertStrictEquals(
        row!.path,
        '/organizations/AjdvjuECVZEgZoFajaIEkg/record-types/',
    );
});

Deno.test('a seeded record\'s document message pair sits at its'
+ ' entity document, its response carrying the record\'s'
+ ' whole state', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    // The document message pair shares its (path, name) with the
    // operation message pair (records' createBodyIdField
    // collapses both onto the SAME name) — distinguish it
    // by PUT, the operation message pair being POST.
    const documentRow = requests.find(
        r => r.name === customerProfileRecordId
            && r.path
                === '/organizations/AjdvjuECVZEgZoFajaIEkg/record-types/'
            && r.method === 'PUT',
    );
    assert(
        documentRow, 'no document message pair for the seeded record',
    );
    // The key set is the falsifiable pin: a key missing from,
    // or spurious in, the stored state drifts from what a GET
    // derives with no document-only check catching it.
    const embedded = messagePairJsonOf(documentRow!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'description', 'id', 'name', 'organization_id',
            'position', 'state',
        ],
    );
});

Deno.test('a seeded record attribute\'s document message pair sits at'
+ ' its nested type-attributes document, its response carrying'
+ ' the attribute\'s whole state and both ACL arrays',
async () => {
    const db = await sharedMockDb();
    const firstAttribute = buildRecordAttributes()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === firstAttribute.id,
    );
    assert(
        row, 'no request row for the seeded attribute',
    );
    assertStrictEquals(
        row!.path,
        '/organizations/AjdvjuECVZEgZoFajaIEkg/record-types/'
        + 'sJxkGGTrPegHqFbQAkXnjw/attributes/',
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'attribute_type', 'constraints', 'id', 'name',
            'options', 'organization_id', 'read_roles',
            'record_type_id', 'sort_order', 'write_roles',
        ],
    );
});

Deno.test('a seeded objective create pair sits at its org-nested'
+ ' entity document, per org', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const starkSeed = OBJECTIVE_SEEDS[0]!;
    // The document message pair now shares this (path, name) with
    // the operation message pair (Task 3's create-time bundle),
    // so a positional/single .find() is unsafe — filter/count
    // instead (the H7/arrival-order hazard class).
    const starkRows = requests.filter(
        r => r.name === starkSeed.id,
    );
    assertStrictEquals(starkRows.length, 2);
    for (const row of starkRows) {
        assertStrictEquals(
            row.path,
            `/organizations/${STARK_ORGANIZATION}/objectives/`,
        );
    }
    const org2Rows = requests.filter(
        r => r.name === ORGANIZATION_TWO_OBJECTIVE.id,
    );
    assertStrictEquals(org2Rows.length, 2);
    for (const row of org2Rows) {
        assertStrictEquals(
            row.path,
            `/organizations/${ORGANIZATION_TWO}/objectives/`,
        );
    }
});

Deno.test('a seeded objective\'s document message pair sits at its'
+ ' entity document, its response carrying id,'
+ ' organization_id, position, and state', async () => {
    const db = await sharedMockDb();
    const starkSeed = OBJECTIVE_SEEDS[0]!;
    const requests = await db.messagePairs.getAll();
    // The document message pair shares its (path, name) with the
    // operation message pair (objectives' createBodyIdField
    // collapses both onto the SAME name) — distinguish it
    // by PUT, the operation message pair being POST.
    const documentRow = requests.find(
        r => r.name === starkSeed.id
            && r.path
                === `/organizations/${STARK_ORGANIZATION}`
                    + '/objectives/'
            && r.method === 'PUT',
    );
    assert(
        documentRow,
        'no document message pair for the seeded objective',
    );
    const embedded = messagePairJsonOf(documentRow!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['id', 'organization_id', 'position', 'state'],
    );
    assertStrictEquals(embedded.body.state, 'active');
});

Deno.test('a seeded objective\'s revision pair sits at its own'
+ ' entity document, its body carrying the five revision'
+ ' keys', async () => {
    const db = await sharedMockDb();
    const starkSeed = OBJECTIVE_SEEDS[0]!;
    const revisionId = seedIdentifier(
        `${starkSeed.id}:${MOCK_SEED_TIMESTAMP}`,
    );
    const requests = await db.messagePairs.getAll();
    const revisionRow = requests.find(
        r => r.name === revisionId
            && r.path
                === `/organizations/${STARK_ORGANIZATION}`
                    + `/objectives/${starkSeed.id}/revisions/`,
    );
    assert(
        revisionRow, 'no revision pair for the seeded objective',
    );
    const embedded = messagePairJsonOf(revisionRow!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'at', 'description', 'id', 'member_id', 'name',
            'objective_id',
        ],
    );
});

Deno.test('a seeded work-order document message pair sits at its'
+ ' org-nested entity document, its first version carrying'
+ ' the work order\'s state', async () => {
    const db = await sharedMockDb();
    const firstWorkOrder = buildLeadToCloseWorkload().workOrders[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.name === firstWorkOrder.id && r.method === 'PUT',
    );
    assert(row, 'no request row for the seeded work order');
    assertStrictEquals(row!.path
        , '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/');
    // The key set is the falsifiable pin: a key missing from,
    // or spurious in, the stored state drifts from what a GET
    // derives with no document-only check catching it.
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'claim', 'events', 'flow_graph', 'id',
            'organization_id', 'position', 'state', 'transition',
        ],
    );
});

Deno.test('a seeded flow-work-order join pair sits at its'
+ ' org-nested join document, its response carrying the'
+ ' join\'s state', async () => {
    const db = await sharedMockDb();
    const firstJoin = buildFlowWorkOrderJoins()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(r => r.name === firstJoin.id);
    assert(row, 'no request row for the seeded join');
    assertStrictEquals(
        row!.path,
        `/organizations/${STARK_ORGANIZATION}/flows/`
            + `${firstJoin.flow_id}/work-orders/`,
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['at', 'flow_id', 'id', 'work_order_id'],
    );
});

Deno.test('a seeded flow-record join pair sits at its org-nested'
+ ' join document, its response carrying the join\'s state',
async () => {
    const db = await sharedMockDb();
    const firstJoin = mockFlowRecords[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(r => r.name === firstJoin.id);
    assert(row, 'no request row for the seeded join');
    assertStrictEquals(
        row!.path,
        `/organizations/${STARK_ORGANIZATION}/flows/`
            + `${firstJoin.flow_id}/records/`,
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['at', 'flow_id', 'id', 'record_id'],
    );
});

// Phase 11 Task 3: the work-order historical-trace carve-out
// closes — every trace event (212 hand-authored + 649 generated)
// and every state_field_value now forms its own pair too, Path A
// (the states / state_field_values rows themselves stay the SAME
// direct writes mock-data.ts already made).

// The received transition's response is the work order's
// version, whose events are this transition's own.
function transitionPairForEvent(
    requests: readonly { method: string; response: string;
        path: string; requester_identity_id: string }[],
    eventId: string,
): { method: string; response: string; path: string;
    requester_identity_id: string } | undefined {
    return requests.find((r) => {
        if (r.method !== 'POST') return false;
        try {
            const embedded = messagePairJsonOf(r.response) as {
                body?: { events?: readonly { id: string }[] };
            };
            return (embedded.body?.events ?? []).some(
                (event) => event.id === eventId,
            );
        } catch {
            return false;
        }
    });
}

Deno.test('a seeded work order\'s first trace event rides its'
+ ' create pair', async () => {
    const db = await sharedMockDb();
    const firstTrace = buildWorkOrderStateEvents()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = transitionPairForEvent(
        requests, firstTrace.id,
    );
    assert(row, 'no request row for the seeded transition');
    assertStrictEquals(
        row!.path,
        `/organizations/${STARK_ORGANIZATION}/work-orders/`,
    );
    assertStrictEquals(row!.method, 'POST');
    const embedded = messagePairJsonOf(row!.response) as {
        body: {
            readonly events: readonly Record<string, unknown>[];
        };
    };
    const event = embedded.body.events.find(
        (candidate) => candidate['id'] === firstTrace.id,
    )!;
    assertEquals(
        Object.keys(event).sort(),
        ['at', 'field_values', 'id', 'member_id', 'state'],
    );
    assertStrictEquals(event['id'], firstTrace.id);
    assertStrictEquals(event['state'], firstTrace.state);
});

Deno.test('a seeded transition pair\'s stored request'
+ ' requester_identity_id matches its recorded event\'s'
+ ' member_id (the role-grant precedent: fingerprints hash'
+ ' ids only, so a wrong-but-real member_id is otherwise'
+ ' fingerprint-invisible)', async () => {
    const db = await sharedMockDb();
    const firstTrace = buildWorkOrderStateEvents()[0]!;
    const requests = await db.messagePairs.getAll();
    const row = transitionPairForEvent(
        requests, firstTrace.id,
    );
    assert(row, 'no request row for the seeded transition');
    const token = await organizationToken(
        'XXZruirZyAOoRpNxaDnpSA', STARK_ORGANIZATION,
    );
    const events = await getWorkOrderEvents(
        db, token, STARK_ORGANIZATION, firstTrace.entity_id,
    );
    const written = events.find(s => s.id === firstTrace.id)!;
    assert(written, 'no versions event for the seeded transition');
    assertStrictEquals(row!.requester_identity_id, written.member_id);
    // Index 0 rides its work order's create, requested by
    // the trace's first member; index 2 is the same work
    // order's third event, a transition by another member,
    // so only a per-event requester matches both.
    const divergingTrace = buildWorkOrderStateEvents()[2]!;
    const divergingRow = transitionPairForEvent(
        requests, divergingTrace.id,
    );
    assert(
        divergingRow,
        'no request row for the diverging transition',
    );
    const divergingEvents =
        await getWorkOrderEvents(
            db, token, STARK_ORGANIZATION,
            divergingTrace.entity_id,
        );
    const divergingWritten = divergingEvents.find(
        s => s.id === divergingTrace.id,
    )!;
    assertStrictEquals(
        divergingRow!.requester_identity_id,
        divergingWritten.member_id,
    );
});

Deno.test('a seeded state_field_value folds into its parent'
+ ' transition body (no bare leaf pair)', async () => {
    const db = await sharedMockDb();
    const firstFieldValue = mockStateFieldValues[0]!;
    const requests = await db.messagePairs.getAll();
    // WO-instance SoT Task 6: a value-bearing seed
    // transition's version records the values on its event's
    // field_values, keyed by attribute id.
    const row = requests.find((r) => {
        if (r.method !== 'POST') return false;
        try {
            const embedded = messagePairJsonOf(r.response) as {
                body?: {
                    events?: readonly {
                        field_values: readonly {
                            attribute_id: string;
                            value: string;
                        }[];
                    }[];
                };
            };
            return (embedded.body?.events ?? []).some(
                (event) => event.field_values.some(
                    (entry) =>
                        entry.attribute_id
                            === firstFieldValue.attribute_id
                        && entry.value === firstFieldValue.value,
                ),
            );
        } catch {
            return false;
        }
    });
    assert(row, 'no transition carries the seeded field value');
    assertMatch(
        row!.path,
        new RegExp(
            `^/organizations/${STARK_ORGANIZATION}`
                + '/work-orders/[^/]+/transition/$',
        ),
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: {
            events: readonly {
                id: string;
                field_values: readonly {
                    attribute_id: string;
                    value: string;
                }[];
            }[];
            instance_id: string;
            record_type_id: string;
        };
    };
    const event = embedded.body.events.find(
        (candidate) =>
            candidate.id === firstFieldValue.state_event_id,
    )!;
    const fold = event.field_values.find(
        (entry) =>
            entry.attribute_id
                === firstFieldValue.attribute_id,
    )!;
    assertStrictEquals(fold.value, firstFieldValue.value);
    assertStrictEquals(
        typeof embedded.body.instance_id, 'string',
    );
    assertStrictEquals(
        typeof embedded.body.record_type_id, 'string',
    );
});

Deno.test('the mock-data seed\'s system identity sits at'
+ ' /identities/',
async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    const row = requests.find(
        r => r.path === '/identities/'
            && r.name === SYSTEM_MEMBER_ID,
    );
    assert(row, 'no system identity pair');
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertStrictEquals(embedded.body.kind, 'service');
});

// Phase 7 Task 5: the scores half of the seed deferral closes —
// every seeded baseline/actual-score row now forms its own
// message pair, driven through postBaselineScoreDocumentOp /
// postActualScoreDocumentOp, mirroring the flow-record join
// precedent above (document + whole state, `id` included). The
// expected rows come straight from buildSeedScoreRows — the SAME
// pure builder pass 1 (seed-message-pairs.ts) and pass 2
// (mock-data.ts) both consume — so this test can never drift
// from what the seed actually wrote.
const scoreRows = buildSeedScoreRows(
    buildScoreSeedProjects(),
    humanMemberPoolsByOrganization(buildMembers()),
    now,
);

Deno.test('a seeded baseline-score pair sits at its org-nested'
+ ' entity document, its response carrying the score\'s state',
async () => {
    const db = await sharedMockDb();
    const firstBaseline = scoreRows.baselines[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(r => r.name === firstBaseline.id);
    assert(row, 'no request row for the seeded baseline score');
    assertStrictEquals(
        row!.path,
        `/organizations/${STARK_ORGANIZATION}/projects/`
            + `${firstBaseline.fields.project_id}`
            + '/objective-baseline-scores/',
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'at', 'id', 'member_id', 'objective_id', 'project_id',
            'score',
        ],
    );
});

Deno.test('a seeded actual-score pair sits at its org-nested'
+ ' entity document, its response carrying the score\'s state',
async () => {
    const db = await sharedMockDb();
    const firstActual = scoreRows.actuals[0]!;
    const requests = await db.messagePairs.getAll();
    const row = requests.find(r => r.name === firstActual.id);
    assert(row, 'no request row for the seeded actual score');
    assertStrictEquals(
        row!.path,
        `/organizations/${STARK_ORGANIZATION}/projects/`
            + `${firstActual.fields.project_id}`
            + '/objective-actual-scores/',
    );
    const embedded = messagePairJsonOf(row!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        [
            'at', 'id', 'member_id', 'objective_id', 'project_id',
            'score',
        ],
    );
});

Deno.test('every seeded STARK objective create\'s requester'
+ ' matches its revision document\'s author', async () => {
    // Guards the pure pre-tx human-member-pool reconstruction
    // (seed-message-pairs.ts's humanMemberPoolsByOrganization)
    // against a reordered-Promise.all regression: pass 1 forms
    // this pair before pass 2 writes any membership row, so the
    // two MUST already agree on which pool position each seeded
    // human occupies. The same member authors the create and
    // its revision, so the create's requester is the author
    // the revision document's state names.
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    for (const starkSeed of OBJECTIVE_SEEDS) {
        const revisionId = seedIdentifier(
            `${starkSeed.id}:${MOCK_SEED_TIMESTAMP}`,
        );
        const revisionRow = requests.find(
            r => r.name === revisionId
                && r.path.includes('/revisions/'),
        );
        assert(
            revisionRow,
            'no revision pair for ' + starkSeed.id,
        );
        const revisionBody = messagePairJsonOf(
            revisionRow!.response,
        ) as { body: { member_id: string } };
        // The document message pair shares this (path, name)
        // with the create, so select by POST, never a
        // positional first match (the H7/arrival-order hazard
        // class).
        const row = requests.find(
            r => r.name === starkSeed.id
                && r.method === 'POST',
        );
        assert(row, 'no request row for ' + starkSeed.id);
        assertStrictEquals(
            row!.requester_identity_id,
            revisionBody.body.member_id,
        );
    }
});

Deno.test('a seeded credential\'s response body carries the full'
+ ' credential key set (Phase 10 Task 6 — content is'
+ ' nondeterministic per reseed, finding 13, so only the'
+ ' key set is falsifiable here)', async () => {
    const db = await sharedMockDb();
    const id = 'hRFubvlhanwDtFRwinlFCA';
    const requests = await db.messagePairs.getAll();
    const requestRow = requests.find(r => r.name === id);
    assert(requestRow, 'no request row for ' + id);
    const responses = await db.messagePairs.getAll();
    const responseRow = responses.find(
        r => r.id === requestRow!.id,
    );
    assert(responseRow, 'no response row for ' + id);
    const embedded = messagePairJsonOf(responseRow!.response) as {
        body: Record<string, unknown>;
    };
    assertEquals(
        Object.keys(embedded.body).sort(),
        ['at', 'id', 'identity_id', 'kind', 'status'],
    );
});

Deno.test('seeded memberships carry type and no'
+ ' role-grant pairs remain', async () => {
    const db = await sharedMockDb();
    const requests = await db.messagePairs.getAll();
    assertStrictEquals(
        requests.filter(r =>
            r.path.includes('/role-grants/')).length,
        0,
    );
    const seatReqs = requests.filter(r =>
        /\/organizations\/[^/]+\/members\//.test(
            r.path,
        ));
    assertStrictEquals(seatReqs.length, 0);
    const memberships = requests.filter(
        r => r.path === '/invitations/',
    );
    assert(memberships.length > 0);
    for (const row of memberships) {
        const embedded = messagePairJsonOf(row.response);
        assert(
            embedded.body.type === 'admin'
            || embedded.body.type === 'member',
            'membership ' + row.name + ' missing type',
        );
    }
});

Deno.test('seed pairs verify against their hashes', async () => {
    const db = await sharedMockDb();
    for (const row of await ownerPairsOf(db)) {
        assertStrictEquals(
            await requestHashOfStored(row),
            row.request_hash,
        );
    }
});

Deno.test('a bootstrap seed populates exactly ten balanced,'
+ ' hash-verified pairs for the current identity and the'
+ ' system identity', async () => {
    const db = memoryDbAdapter();
    await postBootstrap(db, {
        hashPassword: testHashPassword,
    });
    const requests = await db.messagePairs.getAll();
    assertStrictEquals(requests.length, 10);
    const atProfile = requests.filter(
        r => r.path
            === '/invitations/AjdvjuECVZEgZoFajaIEkg'
                + ':XXZruirZyAOoRpNxaDnpSA/'
            && r.name === 'profile',
    );
    assertStrictEquals(atProfile.length, 1);
    assertStrictEquals(
        messagePairJsonOf(atProfile[0]!.response).body['title'],
        'Admin',
    );
    const atMemberPii = requests.filter(
        r => r.path
            === '/invitations/AjdvjuECVZEgZoFajaIEkg'
                + ':XXZruirZyAOoRpNxaDnpSA/'
            && r.name === 'pii',
    );
    assertStrictEquals(atMemberPii.length, 1);
    assertEquals(
        messagePairJsonOf(atMemberPii[0]!.response).body,
        bootstrapCurrentMemberPiiBody(),
    );
    const atIdentity = requests.filter(
        r => r.path === '/identities/'
            && r.name === 'XXZruirZyAOoRpNxaDnpSA',
    );
    assertStrictEquals(atIdentity.length, 1);
    const atSystem = requests.filter(
        r => r.path === '/identities/'
            && r.name === SYSTEM_MEMBER_ID,
    );
    assertStrictEquals(atSystem.length, 1);
    const atSeat = requests.filter(
        r => r.path
            === `/organizations/${STARK_ORGANIZATION}/members/`
            && r.name === 'XXZruirZyAOoRpNxaDnpSA',
    );
    assertStrictEquals(atSeat.length, 0);
    const atPii = requests.filter(
        r => r.path === '/identities/XXZruirZyAOoRpNxaDnpSA/'
            && r.name === 'pii',
    );
    assertStrictEquals(atPii.length, 1);
    const atDefaultOrganization = requests.filter(
        r => r.path
            === '/identities/XXZruirZyAOoRpNxaDnpSA/default-organization/'
            && r.name === '',
    );
    assertStrictEquals(atDefaultOrganization.length, 1);
    const atOrganization = requests.filter(
        r => r.path === '/organizations/'
            && r.name === STARK_ORGANIZATION,
    );
    assertStrictEquals(atOrganization.length, 1);
    for (const row of await ownerPairsOf(db)) {
        assertStrictEquals(
            await requestHashOfStored(row),
            row.request_hash,
        );
    }
});

Deno.test('the claim birth id is distinct for each work order'
+ ' and from every trace event id', () => {
    const traces = [
        ...buildWorkOrderStateEvents(),
        ...buildLeadToCloseWorkload().stateEvents,
    ];
    const eventIds = new Set(traces.map((e) => e.id));
    const ids = [
        ...buildWorkOrders(),
        ...buildLeadToCloseWorkload().workOrders,
    ].map((wo) => workOrderClaimEventId(wo.id));
    assertStrictEquals(new Set(ids).size, 145);
    assertEquals(ids.filter((id) => eventIds.has(id)), []);
    assertStrictEquals(
        workOrderClaimEventId('xqcXYHXBJJXcLkRYkRngKA'),
        'oFyLhsd2EDgP4un8UY0H-A',
    );
});

Deno.test('claiming a seeded work order expires its birth'
+ ' claim', async () => {
    const db = await seededMockDb();
    const path = '/organizations/' + STARK_ORGANIZATION
        + '/work-orders/pJ3ifccWP7aUR3G66Wv8Dg';
    const token = await organizationToken(
        'MQFcPtrZPIGjMCRAXtZUnA', STARK_ORGANIZATION,
    );
    const head = await handleRequest(db, apiRequest({
        method: 'GET', path, token,
    }));
    const tag = head.headers.get('etag')!;
    await head.body?.cancel();
    const at = nowUtc();
    const claimed = await handleRequest(db, apiRequest({
        method: 'PUT', path: path + '/claim', token,
        headers: { 'If-Match': tag },
        body: {
            claimEventId: generateIdentifier(),
            claimAt: at,
            expireEventId: generateIdentifier(),
            expireAt: at,
        },
    }));
    assertStrictEquals(claimed.status, 200);
    const version = (await messageOfResponse(claimed))
        .body().toValue() as {
            events: { state: string, member_id: string }[],
        };
    assertEquals(version.events.map((e) => e.state), [
        'claim_expired', 'claimed',
    ]);
    assertStrictEquals(
        version.events[0]!.member_id,
        'RPzLGrWcstxLaHoBcViPLQ',
    );
});
