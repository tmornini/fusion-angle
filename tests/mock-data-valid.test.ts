import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { postBootstrap } from '../api/mock-data.ts';
import { personHasAccount } from '../api/sign-up-links.ts';
import { membershipsOfIdentity } from
    '../api/memberships.ts';
import { deriveDocumentsAt } from
    '../api/derive-documents.ts';
import {
    canonicalPath,
    membershipProfilePathOf,
    responseRecordOf,
} from '../api/message-pair.ts';
import { buildUnaffiliatedIdentity } from
    '../api/mock-data/members.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    validateIdeaEntity,
    validateProjectEntity,
    validateFlowEntity,
    validateOrganizationEntity,
    validateIdeaSubmissionEntity,
    validateProjectFlowEntity,
    validateWorkOrderVersion,
    validateFlowWorkOrderEntity,
    validateStateFieldValueEntity,
    validateStateEntity,
    validateBaselineScoreEntity,
    validateActualScoreEntity,
    validateMemberPiiWrite,
} from '../api/validators.ts';
import {
    deriveIdeaSubmissions,
} from '../api/derive-ideas.ts';
import { deriveProjectFlows } from
    '../api/derive-project-flows.ts';
import {
    deriveBaselineScores,
    deriveActualScores,
} from '../api/derive-project-scores.ts';
import {
    deriveFlows,
} from '../api/derive-flows.ts';
import {
    deriveOrganization,
    deriveOrganizations,
} from '../api/derive-organizations.ts';
import {
    documentCollectionGetHandler,
    documentFamilyWiring,
    documentGetHandler,
    type DocumentFamilyWiring,
} from '../api/document-family.ts';
import {
    pickString,
    validateWorkOrderDocumentBody,
} from '../api/validators.ts';
import { postWorkOrderDocumentOp } from
    '../api/routes.ts';
import { deriveFlowWorkOrders } from
    '../api/derive-flow-work-orders.ts';
import {
    deriveInvitationStates,
} from '../api/derive-states.ts';
import { buildIdeas } from '../api/mock-data/ideas.ts';
import {
    assignOrganization,
    STARK_ORGANIZATION,
    ORGANIZATION_TWO,
} from '../api/mock-data/seed-constants.ts';
import { buildWorkOrders } from
    '../api/mock-data/work-orders.ts';
import {
    buildLeadToCloseWorkload,
} from '../api/mock-data/lead-to-close-flow.ts';
import { l2cFlowId } from
    '../api/mock-data/lead-to-close-flow.ts';
import {
    SYSTEM_MEMBER_ID,
    type Id,
    type WorkOrderEntity,
    type StateEntity,
} from '../shared/types.ts';
import { seededMockDb } from './mock-seed.ts';
import {
    deriveIdentityKind,
    deriveIdentityPiiRows,
    deriveUnwrittenPersonIds,
} from '../api/derive-identity-spine.ts';
import {
    bioOf,
    displayNameOf,
    phoneOf,
} from '../shared/text-rules.ts';
import { organizationToken } from './token-fixtures.ts';
import { getWorkOrderEvents } from
    './fixtures/work-order-events.ts';

// Entity validators take Omit<T, 'id'> and reject an extra
// "id" key, so strip the id before validating each row.
function withoutId(
    row: { id: string },
): Record<string, unknown> {
    const { id: _omit, ...rest } = row;
    return rest;
}

type Validator = (b: Record<string, unknown>) => unknown;

async function seededDb(): Promise<MemoryDbAdapter> {
    return seededMockDb();
}

// Every seeded work order's lifecycle across both seeded
// organizations, by the versions read (the bulk fold is gone
// — spec 2026-09-15 § 5): one collection read per
// organization lists the ids, then one versions read each.
// An event names no work order (the path does), so each row
// carries the id the read named, as a StateEntity does.
async function seededWorkOrderLifecycle(
    db: MemoryDbAdapter,
): Promise<StateEntity[]> {
    const rows: StateEntity[] = [];
    for (const organization of [
        STARK_ORGANIZATION, ORGANIZATION_TWO,
    ]) {
        const prefix = canonicalPath(
            organization, '/work-orders/',
        );
        const heads = deriveDocumentsAt(
            await db.messagePairs.getCollectionPairs(prefix),
            prefix,
        );
        const token = await organizationToken(
            'XXZruirZyAOoRpNxaDnpSA', organization,
        );
        for (const workOrderId of heads.keys()) {
            const events = await getWorkOrderEvents(
                db, token, organization, workOrderId,
            );
            rows.push(...events.map((event) => ({
                id: event.id,
                entity_id: workOrderId,
                state: event.state,
                member_id: event.member_id,
                at: event.at,
            })));
        }
    }
    return rows;
}

const READER: Id = 'XXZruirZyAOoRpNxaDnpSA';

function wiringOf(family: string): DocumentFamilyWiring {
    const wiring = documentFamilyWiring(family);
    if (wiring === undefined) {
        throw new Error('no wiring registered for ' + family);
    }
    return wiring;
}

function getDocument(
    db: MemoryDbAdapter, family: string, organization: Id,
    id: Id,
): Promise<unknown> {
    return documentGetHandler(wiringOf(family))(
        db, [organization, id], READER, organization, [],
    );
}

async function getCollection(
    db: MemoryDbAdapter, family: string, organization: Id,
): Promise<{ id: Id; state: string }[]> {
    const rows = await documentCollectionGetHandler(
        wiringOf(family),
    )(db, [organization], READER, organization, []);
    return rows as { id: Id; state: string }[];
}

// Each entry: table name, getAll fn, validator.
// Phase Final Task 2: members/humanMembers/aiMembers seed
// row halves stripped — non-empty pins retired with the
// tables; message-plane coverage lives in drift-roster.
const TABLES: ReadonlyArray<[
    string,
    (db: MemoryDbAdapter) => Promise<{ id: string }[]>,
    Validator,
]> = [
    // states re-homed below (Phase Final Task 2:
    // states ROW half stripped).
];

const WORK_ORDERS_WIRING: DocumentFamilyWiring = {
    family: 'work-orders',
    httpNest: 'organization',
    lifecycle: 'stateless',
    notFoundTable: 'work_orders',
    validateDocument: validateWorkOrderDocumentBody,
    documentOp: postWorkOrderDocumentOp,
    entityOf: (document, organization) => ({
        id: document.name,
        organization_id: organization,
        ...document.body,
    }),
};

// Phase Final Task 2 / C3: bulk deriveStates retired — the
// idea/project/objective/record-type legs rode the retired
// walk (deriveIdeaStateHistory et al., now read through GET
// above); the work-order rows are the versions read's events,
// each carrying the id the read named, and the
// invitation-state rows come from the surviving derive; both
// still owe validateStateEntity a caller.
Deno.test(
    'work-order and invitation state rows validate as'
    + ' StateEntity',
    async () => {
        const db = await seededDb();
        const rows = [
            ...await seededWorkOrderLifecycle(db),
            ...await deriveInvitationStates(db),
        ];
        assert(rows.length > 0, 'state rows empty');
        for (const row of rows) {
            validateStateEntity(withoutId(row));
        }
    },
);

for (const [name, getAll, validate] of TABLES) {
    Deno.test(
        `mock-data seeds non-empty ${name}`,
        async () => {
            const db = await seededDb();
            const rows = await getAll(db);
            assert(
                rows.length > 0,
                `${name} should not be empty`,
            );
        },
    );

    Deno.test(
        `mock-data ${name} rows pass the validator`,
        async () => {
            const db = await seededDb();
            const rows = await getAll(db);
            for (const row of rows) {
                validate(withoutId(row));
            }
        },
    );
}

// Phase Final Task 2: ideas(+idea_submissions) seed row halves
// stripped — validate the derived plane (message-plane truth).
Deno.test('mock-data seeds non-empty ideas per org',
async () => {
    const db = await seededDb();
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const ideas = await getCollection(
            db, 'ideas', organization,
        );
        assert(
            ideas.length > 0,
            'ideas empty in org ' + organization,
        );
        for (const idea of ideas) {
            // GET stamps lifecycle state; validateIdeaEntity is
            // entity-fields only — strip the stamp before gate.
            const {
                state: _s,
                ...entity
            } = withoutId(idea) as Record<string, unknown> & {
                state: string;
            };
            void _s;
            assert(
                typeof idea.state === 'string'
                && idea.state.length > 0,
                'idea ' + idea.id + ' missing state',
            );
            validateIdeaEntity(entity);
        }
    }
});

Deno.test('mock-data derived idea submissions pass validator',
async () => {
    const db = await seededDb();
    const seeds = buildIdeas().map((idea, index) => ({
        id: idea.id,
        organization: assignOrganization(index),
    }));
    let total = 0;
    for (const { id, organization } of seeds) {
        const subs = await deriveIdeaSubmissions(
            db, organization, id,
        );
        total += subs.length;
        for (const sub of subs) {
            validateIdeaSubmissionEntity(withoutId(sub));
        }
        // Per-idea GET also validates the single-get path.
        await getDocument(db, 'ideas', organization, id);
    }
    assert(total > 0, 'no derived idea submissions');
});

// Phase Final Task 2: projects(+project_flows+scores) seed
// row halves stripped — validate the derived plane.
Deno.test('mock-data seeds non-empty projects per org',
async () => {
    const db = await seededDb();
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const projects = await getCollection(
            db, 'projects', organization,
        );
        assert(
            projects.length > 0,
            'projects empty in org ' + organization,
        );
        for (const project of projects) {
            // GET stamps lifecycle state; validateProjectEntity
            // is entity-fields only — strip the stamp before
            // gate.
            const {
                state: _s,
                ...entity
            } = withoutId(project) as Record<string, unknown>
                & {
                    state: string;
                };
            void _s;
            assert(
                typeof project.state === 'string'
                && project.state.length > 0,
                'project ' + project.id + ' missing state',
            );
            validateProjectEntity(entity);
        }
    }
});

Deno.test('mock-data derived project_flows pass validator',
async () => {
    const db = await seededDb();
    let total = 0;
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const projects = await getCollection(
            db, 'projects', organization,
        );
        for (const project of projects) {
            const joins = await deriveProjectFlows(
                db, organization, project.id,
            );
            total += joins.length;
            for (const join of joins) {
                validateProjectFlowEntity(withoutId(join));
            }
        }
    }
    assert(total > 0, 'no derived project_flows');
});

Deno.test('mock-data derived baseline/actual scores pass'
+ ' validators', async () => {
    const db = await seededDb();
    let baselineTotal = 0;
    let actualTotal = 0;
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const projects = await getCollection(
            db, 'projects', organization,
        );
        for (const project of projects) {
            const baselines = await deriveBaselineScores(
                db, organization, project.id,
            );
            baselineTotal += baselines.length;
            for (const row of baselines) {
                validateBaselineScoreEntity(withoutId(row));
            }
            const actuals = await deriveActualScores(
                db, organization, project.id,
            );
            actualTotal += actuals.length;
            for (const row of actuals) {
                validateActualScoreEntity(withoutId(row));
            }
        }
    }
    assertStrictEquals(baselineTotal, 49);
    assertStrictEquals(actualTotal, 704);
});

// The Office of Time: every persisted `at` is 6-digit
// microsecond zulu (SCHEMA.md). The append-only `states` log is
// seeded AND appended at runtime, so a seed that mints a
// different width than nowUtc() makes "latest by `at`" sort
// wrong under lexical compare. Scores re-homed to the derive
// plane (Phase Final Task 2).
const ZULU_6 =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

// Phase Final Task 2 / C3: pin the work-order events' .at
// via the versions read (message plane is truth).
Deno.test('mock-data work-order versions events .at is'
+ ' 6-digit zulu',
async () => {
    const db = await seededDb();
    const rows = [
        ...await seededWorkOrderLifecycle(db),
    ];
    assert(rows.length > 0, 'versions events empty');
    for (const row of rows) {
        assertMatch(
            row.at, ZULU_6,
            'row ' + row.id + ' in versions events',
        );
    }
});

Deno.test('mock-data derived score .at is 6-digit zulu',
async () => {
    const db = await seededDb();
    let checked = 0;
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const projects = await getCollection(
            db, 'projects', organization,
        );
        for (const project of projects) {
            for (const row of [
                ...await deriveBaselineScores(
                    db, organization, project.id,
                ),
                ...await deriveActualScores(
                    db, organization, project.id,
                ),
            ]) {
                assertMatch(
                    row.at, ZULU_6,
                    'score ' + row.id,
                );
                checked += 1;
            }
        }
    }
    assert(checked > 0, 'no derived scores');
});

// Phase Final Task 2: organizations ROW half stripped —
// validate the derived plane (message-plane truth).

Deno.test('mock-data seeds non-empty derived organizations',
async () => {
    const db = await seededDb();
    const organizations = await deriveOrganizations(db);
    assert(organizations.length >= 2);
    // Phase Final Stage B: organizations table retired.
});

Deno.test('mock-data derived organization passes the validator',
async () => {
    const db = await seededDb();
    const organization = await deriveOrganization(db
        , 'AjdvjuECVZEgZoFajaIEkg');
    validateOrganizationEntity(withoutId(organization));
});

// The seed writes below the gates, so the rule the gates hold
// a name to is pinned here: every seeded name of a person, an
// organization, an AI member, and a service member is one the
// rule accepts as it stands.
Deno.test('every seeded name is one the name rule accepts',
async () => {
    const db = await seededDb();
    const organizations = await deriveOrganizations(db);
    const names = [
        ...organizations.map((organization) => organization.name),
        ...(await deriveIdentityPiiRows(db)).map((pii) => pii.name),
    ];
    let counted = 0;
    for (const organization of organizations) {
        for (const family of ['/ai-agents/', '/services/']) {
            const prefix = canonicalPath(organization.id, family);
            const heads = deriveDocumentsAt(
                await db.messagePairs.getCollectionPairs(prefix),
                prefix,
            );
            for (const document of heads.values()) {
                names.push(pickString(document.body, 'name'));
                counted += 1;
            }
        }
    }
    assert(counted > 0, 'no seeded AI or service member');
    for (const name of names) {
        assertStrictEquals(displayNameOf(name), name, name);
    }
});

// The seed writes a person's phone and bio below the gate as
// well, so every seeded one is pinned to the rule here.
Deno.test('every seeded phone and bio is one its rule accepts',
async () => {
    const rows = await deriveIdentityPiiRows(await seededDb());
    assert(rows.some((pii) => pii.phone !== ''), 'no seeded phone');
    assert(rows.some((pii) => pii.bio !== ''), 'no seeded bio');
    for (const { phone, bio } of rows) {
        assertStrictEquals(phoneOf(phone), phone, phone);
        assertStrictEquals(bioOf(bio), bio, bio);
    }
});

// The seed writes each seat's member PII below the gate, so
// every one it writes there is pinned to the gate's own
// judgment, and the seeded invitation's, which lands
// through the invitation's statement pending-era, is pinned
// as it is: an empty name, phone, and bio, and the invited
// address.
Deno.test('every seeded human seat holds a valid member PII',
async () => {
    const db = await seededDb();
    const invitee = buildUnaffiliatedIdentity();
    const invitationSlot = membershipProfilePathOf(membershipNameOf(
        STARK_ORGANIZATION, invitee.id,
    ));
    const held = (await db.messagePairs.getAll())
        .filter((pair) => pair.path.startsWith('/invitations/')
            && pair.name === 'pii');
    const bodies = held
        .filter((pair) => pair.path !== invitationSlot)
        .map((pair) => responseRecordOf(pair.response));
    assertStrictEquals(bodies.length, 12);
    for (const body of bodies) {
        assert(body, 'a seeded member PII holds no body');
        assertEquals<unknown>(body, validateMemberPiiWrite(body));
    }
    const pending = held
        .filter((pair) => pair.path === invitationSlot)
        .map((pair) => responseRecordOf(pair.response));
    assertStrictEquals(pending.length, 1);
    assertEquals(pending[0], {
        name: '', email: invitee.email, phone: '', bio: '',
    });
});

// A sign-up completes a person with no identity PII, found by
// a seat's member PII. The seeds write below the doors, so
// neither may leave such a person, and every person whose
// identity PII holds an address has an account, so forgot
// password reaches them.
Deno.test('no seeded address stands unclaimed', async () => {
    const bootstrapped = memoryDbAdapter();
    await postBootstrap(bootstrapped);
    for (const db of [await seededDb(), bootstrapped]) {
        assertEquals(await deriveUnwrittenPersonIds(db), []);
        const addressed = (await deriveIdentityPiiRows(db))
            .filter((pii) => pii.email !== '');
        let people = 0;
        for (const { id } of addressed) {
            if (await deriveIdentityKind(db, id) !== 'person') continue;
            people += 1;
            assert(await personHasAccount(db, id), id + ' has no account');
        }
        assert(people > 0, 'no seeded person holds an address');
    }
});

// Phase Final Task 2: flows seed row half stripped — validate
// the derived plane (message-plane truth). Graph shape is
// pinned by mock-data-flow-relations (pair graph equals
// authored).
Deno.test('mock-data seeds non-empty derived flows per org',
async () => {
    const db = await seededDb();
    for (const organization of ['AjdvjuECVZEgZoFajaIEkg'
        , 'BBjWJsjYIDkTRKIIPrzWRw']) {
        const flows = await deriveFlows(db, organization);
        assert(
            flows.length > 0,
            'flows empty in org ' + organization,
        );
        for (const flow of flows) {
            // FlowWithGraph carries graph — strip it before
            // validateFlowEntity.
            const { graph: _g, ...entity } = flow;
            validateFlowEntity(withoutId(entity));
            assert(
                typeof flow.graph === 'object'
                && flow.graph !== null
                && !Array.isArray(flow.graph),
                'flow ' + flow.id + ' missing graph',
            );
        }
    }
});

// Phase Final Task 2: work-orders + joins + SFV from the
// message plane (row halves stripped).
Deno.test('mock-data seeds non-empty derived work orders',
async () => {
    const db = await seededDb();
    const heads = await db.messagePairs.getCollectionHeadPairs(
        canonicalPath(STARK_ORGANIZATION, '/work-orders/'),
    );
    assert(heads.length > 0, 'work orders empty');
    for (const head of heads) {
        validateWorkOrderVersion(responseRecordOf(head.response)!);
    }
});

Deno.test('mock-data derived flow-work-order joins pass validator',
async () => {
    const db = await seededDb();
    const flowIds = [
        'esKujtyQFYUJaVSXWwavzA',
        'DDUhYDIRInXtIrRraxcyHQ',
        l2cFlowId,
    ];
    let total = 0;
    for (const flowId of flowIds) {
        const joins = await deriveFlowWorkOrders(
            db, STARK_ORGANIZATION, flowId,
        );
        total += joins.length;
        for (const join of joins) {
            validateFlowWorkOrderEntity(withoutId(join));
        }
    }
    assert(total > 0, 'no flow-work-order joins');
});

Deno.test('mock-data derived seed SFV pairs pass validator',
async () => {
    const db = await seededDb();
    // Seed field values ride the versions' events (C4). Pin
    // non-empty union over every seeded WO's events.
    const woIds = [
        ...buildWorkOrders().map(w => w.id),
        ...buildLeadToCloseWorkload().workOrders.map(w => w.id),
    ];
    const token = await organizationToken();
    let total = 0;
    for (const id of woIds) {
        const history = await getWorkOrderEvents(
            db, token, STARK_ORGANIZATION, id,
        );
        for (const ev of history) {
            total += ev.field_values.length;
            for (const fv of ev.field_values) {
                assert(
                    !('cleared' in fv),
                    'a seeded field value is a set row',
                );
                validateStateFieldValueEntity({
                    state_event_id: ev.id,
                    attribute_id: fv.attribute_id,
                    value: fv.value,
                });
            }
        }
    }
    assert(total >= 7, 'expected >=7 SFV, got ' + total);
    // Phase Final Stage B: state_field_values table retired.
});

// The Workbox inbox resolves every work-order transition's
// author through the org-scoped member map (memberName).
// A transition stamped by a member who is not in the work
// order's org is therefore an impossible state — it crashes
// the inbox rather than degrading. Pin the invariant here so
// a cross-org author in the seed (e.g. a Wayne member on a
// Stark flow node) fails the suite instead of production.

Deno.test(
    'every work-order transition author belongs to'
    + ' the work order\'s org',
    async () => {
        const db = await seededDb();
        // Phase Final Task 2: WO org from message plane.
        const workOrders = await documentCollectionGetHandler(
            WORK_ORDERS_WIRING,
        )(
            db, [], 'XXZruirZyAOoRpNxaDnpSA', STARK_ORGANIZATION, [],
        ) as WorkOrderEntity[];
        // C3: bulk deriveStates retired — WO lifecycle
        // from each work order's versions read.
        const states = await seededWorkOrderLifecycle(db);
        // Phase Final Task 2: memberships + members from
        // the message plane.
        const organizationByWo = new Map(
            workOrders.map(w => [w.id, w.organization_id]),
        );
        const authorIds = new Set(
            states
                .filter(s => organizationByWo.has(s.entity_id))
                .map(s => s.member_id),
        );
        const organizationsByMember =
            new Map<string, Set<string>>();
        for (const identityId of authorIds) {
            const rows = await membershipsOfIdentity(
                db, identityId,
            );
            organizationsByMember.set(
                identityId,
                new Set(rows.map(m => m.organization_id)),
            );
        }
        const agentPrefix = canonicalPath(
            STARK_ORGANIZATION, '/ai-agents/',
        );
        const [agentRequests] =
            await Promise.all([
                db.messagePairs.getCollectionPairs(agentPrefix),
                db.messagePairs.getCollectionPairs(agentPrefix),
            ]);
        const agentIds = new Set(
            deriveDocumentsAt(agentRequests, agentPrefix).keys(),
        );
        const violations = new Set<string>();
        for (const s of states) {
            const woOrganization =
                organizationByWo.get(s.entity_id);
            if (woOrganization === undefined) continue;
            if (s.member_id === SYSTEM_MEMBER_ID) continue;
            if (agentIds.has(s.member_id)) continue;
            const organizations =
                organizationsByMember.get(s.member_id);
            if (
                organizations === undefined
                || !organizations.has(woOrganization)
            ) {
                violations.add(
                    s.member_id + ' in org ' + woOrganization,
                );
            }
        }
        assertEquals(
            [...violations],
            [],
            'cross-org work-order transition authors: '
            + [...violations].join('; '),
        );
    },
);
