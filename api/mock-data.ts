import type { DbAdapter, VisiblePair } from './db.ts';
import type { BackedDbAdapter } from './db-backed.ts';
import { MemoryStorageBackend } from
    './backend-memory.ts';
import {
    postSeedLanding,
    rehearse,
    type SeedRehearsal,
} from './ledger-seed.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';

import {
    postIdeaDocumentOp,
    postIdeaSubmissionOp,
    postProjectDocumentOp,
    postFlowCreationOp,
    postFlowDocumentOp,
    postWorkOrderCreationOp,
    postWorkOrderTransitionOp,
    postSeedWorkOrderTransitionOp,
    postWorkOrderBindingOp,
    postInstancePatchOp,
    postFlowRecordDocumentOp,
    postRecordWriteOp,
    postObjectiveCreationOp,
    postIdentityPiiDocumentOp,
    postBaselineScoreDocumentOp,
    postActualScoreDocumentOp,
    postIdentityDocumentOp,
    postIdentityCredentialDocumentOp,
    postAiAgentDocumentOp,
    postOrganizationDocumentOp,
    identityDocumentBodyOf,
} from './routes.ts';
import { putIdentityDefaultOrganization } from
    './organization-requests.ts';
import {
    postSeedInvitation,
    putInvitationOnOrganizationNest,
} from './invitations-domain.ts';
import { putMembershipProfile } from './membership-profile.ts';
import { putMemberPii } from './member-pii.ts';
import type {
    FlowCreationMessagePairs,
    RecordWriteMessagePairs,
    ObjectiveCreationMessagePairs,
} from './routes.ts';
import type {
    Id,
    StateEntity,
} from '../shared/types.ts';
import {
    SYSTEM_MEMBER_ID,
    nowUtc,
} from '../shared/types.ts';
import { generatePassword } from
    '../shared/secret.ts';
import { hashPassword } from '../shared/password-hash.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    PROFILE_ROUTE_PATTERN,
    type MessagePair,
} from './message-pair.ts';
import {
    humanMemberPoolsByOrganization,
    now,
    pickHumanMember,
    seedIdentifier,
} from './mock-data/seed-kit.ts';
import {
    MOCK_SEED_TIMESTAMP,
    STARK_ORGANIZATION,
    ORGANIZATION_TWO,
} from './mock-data/seed-constants.ts';
import { buildAiMembers } from './mock-data/ai-members.ts';
import {
    buildMembers,
    buildUnaffiliatedIdentity,
} from './mock-data/members.ts';
import {
    buildIdeas,
    buildIdeaSubmissions,
} from './mock-data/ideas.ts';
import {
    buildFlows,
    buildFlowGraphRelations,
} from './mock-data/flows.ts';
import {
    buildProjects,
} from './mock-data/projects.ts';
import {
    OBJECTIVE_SEEDS,
} from './mock-data/objectives.ts';
import {
    buildRecords,
    buildRecordAttributes,
} from './mock-data/records.ts';
import {
    buildWorkOrders,
    buildFlowWorkOrderJoins,
    buildWorkOrderStateEvents,
} from './mock-data/work-orders.ts';
import {
    buildLeadToCloseWorkload,
} from './mock-data/lead-to-close-flow.ts';
import {
    ideaGenesis,
    projectGenesis,
    flowStateEvents,
    recordGenesis,
    mockProjectFlows,
    mockFlowRecords,
    ideaSeedBody,
    ideaSubmissionSeedBody,
    projectSeedBody,
    projectOrg2,
    projectOrganizationFor,
    buildScoreSeedProjects,
    flowSeedBody,
    flowOrg2SeedBody,
    workOrderCreateSeedBody,
    seedWorkOrderTraces,
    transitionSeedBody,
    flowRecordJoinSeedBody,
    recordSeedBody,
    objectiveSeedBody,
    formMockDataMessagePairs,
    formBootstrapMessagePair,
    formSeedCredentialMessagePairs,
    seedMessagePairKey,
    ORGANIZATION_TWO_OBJECTIVE,
    MEMBERSHIP_ITEM_ROUTE,
    membershipSeedBody,
    membershipProfileSeedBody,
    memberPiiSeedBody,
    identityPersonSeedBody,
    bootstrapCurrentProfileBody,
    humanMemberPiiSeedBody,
    bootstrapCurrentMemberPiiBody,
    identityCredentialSeedBody,
    SEED_INSTANCE_ID,
    SEED_RECORD_TYPE_ID,
    WO01_ID,
    formInstanceChainSeedInput,
    formWorkOrderInstanceSeedInputs,
    formInstanceBindingSeedPair,
    formInstanceTransitionSeedPair,
    flowRecordOrganizationFor,
    defaultOrganizationSeedBody,
    memberPrimaryOrganization,
    seatOrganizationsOf,
    seededMembershipTypeOf,
    seededOrganizationBody,
    formInvitationSeedInput,
} from './mock-data/seed-message-pairs.ts';
import type {
    InstanceBindingSeedInput,
    InstanceChainSeedInput,
    InstanceTransitionSeedInput,
    InvitationSeedInput,
} from './mock-data/seed-message-pairs.ts';
import { instancesUriPrefix } from
    './derive-record-instances.ts';
import { workOrderHeadFor } from './derive-states.ts';
import { buildSeedScoreRows } from './mock-data/scores.ts';
import {
    ATTRIBUTE_DETAIL_PATTERN,
    RECORD_TYPES_COLLECTION_PATTERN,
    RECORD_TYPE_DETAIL_PATTERN,
} from './family-registry.ts';

// A missing pair here is a pass-1/pass-2 wiring bug (a dropped
// or mis-keyed invocation), never an expected condition — crash
// loud rather than silently write the row with no pair.
function requireMessagePair(
    messagePairs: ReadonlyMap<string, MessagePair>, key: string,
): MessagePair {
    const messagePair = messagePairs.get(key);
    if (messagePair === undefined) {
        throw new Error(
            'seed formed no message pair for ' + key,
        );
    }
    return messagePair;
}

// The seeded sign-ins, returned so the operator
// sees each password once. The seed never stores a
// plaintext: each password's hash lands in its
// identities/:id/credentials/:cid document, and the
// plaintexts live only in this return value.
export interface SeededIdentityCredential {
    readonly identityId: string;
    readonly username: string;
    readonly password: string;
}

// The seeded sign-ins, returned so the operator
// sees each password once. The seed never stores a
// plaintext: each password's hash lands in its
// identities/:id/credentials/:cid document, and the
// plaintexts live only in this return value.
export interface SeededCredentials {
    readonly identities:
        readonly SeededIdentityCredential[];
}

// The sign-ins, and beside them the root pair's hash in
// hex that the landing wrote, for the seed's own line.
export type LandedSeed = SeededCredentials & {
    readonly rootPairHashHex: string;
};

// Mint a password for every login-capable person
// identity, and hash them all first: the credential documents
// embed the hashes (Sequence, step 1). A placeholder
// would not verify through /authentication/authorize.
// Recipients are the in-memory person list, never a
// row scan.

const SEED_PASSWORD_CREDENTIAL_BY_IDENTITY:
    Readonly<Record<string, string>> = {
    'MQFcPtrZPIGjMCRAXtZUnA': 'LaequOyCoUesHcujaVqOMA',
    'VvzFEpfYONDAsCCwNlIFCQ': 'IFhgIHadHsALGCKLIOssbg',
    'zyGBRshxOnKHUfcyFRqowg': 'uyfznoPqIuXmXpCcRECzXQ',
    'DAjUkaBUIZbXSQeoLDZEXQ': 'hMyWhWPpuQsyGuhoqjnIIQ',
    'CJrglMsNBxOWWfbihHQSeg': 'BYheHlJLizGxgfwfSCelMg',
    'IzdIgJaTTfIZQUudGcmdtA': 'XzeLDCkqriuWnqXphMgIkQ',
    'SsVAZghfSzMZRZmxNKIizw': 'PAoLzUXIczjduyLpIVhkWA',
    'jrMOZzVdWXvLgMpcHoyBTw': 'eVUgUIJnGrvddYcojUXPPg',
    'RPzLGrWcstxLaHoBcViPLQ': 'qDAmzkUKHjUmzObmTGmrKQ',
    'ovKCDVqguNMVIiAyjSYeIg': 'oqpasBaTuYshSZlMeAIfXA',
    'XXZruirZyAOoRpNxaDnpSA': 'hRFubvlhanwDtFRwinlFCA',
    'VbxXtvAkgQzhoXQZkbnHVg': 'VhzYtBXmJdbLNwCzUIULZg',
    'dmGzDTZwsyIYCQhhRISXrw': 'BpqpoywaRNVNGplpFduhSw',
    'qbtQzOgP8OTJSr9Idicllg': 'Foe97qlbGsDqwE_Xq4yizQ',
    'GIo3puu_xoFWELY0Dsdklg': 'kGB8qfzle_4R3rJvLEFIlg',
    'uVgzITlKxKcWZtGSPzmsqA': 'OKUnRcADsiFabnVTmveTFA',
    'JbaPyILUCkLRVIVxJlHMSg': 'doiqitfReBBNaXouPmQNpA',
    'rgrOKkoZRGtCKXoZCKwkTw': 'xWvGfhdTzelnxfPOrqmuKA',
    'PVNrLzrfvTzAwGkxEOvTdw': 'HlLxYJTogBPjopIKArIPIw',
    'VhtqMAOlJREIqexMYxwZOQ': 'CyPrwmgvqrgXHIzqhCTCQQ',
    'filDOGmwcxtlYjNqiNTFeg': 'IkggeGVkMnqXJXBnvzhfsg',
    'xaLPEsKuiAJXlaNLnHLVkw': 'DvpItaUQVNMKcWyQsQETiQ',
    'WxXaodvJSfkEjgtLcoIAHw': 'HcIoKyHvRGMxcVWDLfEBOw',
    'kHaSgLhnsobjMXxNLEzpBw': 'tgsWnFRPItnMUlpJYXxaug',
    'PLJUlcSlswqOmpGbwDzwZw': 'FdnYnVJMdUUCCnNsqiiJuA',
    'RlVXjLbPPTsOimpvwqwLsA': 'HRmZCqpEiBfirOXNJkpRAA',
    'JfHbTXkOyLzJSNWFWFGrMg': 'QzqHjTvgpVUPAEDdaIHAUQ',
    'zuIFDMrBwxTWqLJpRrQWog': 'ljBZzdcZWOSvCekzDQwlOA',
    'hPrdaZfedPOJYevSaGziHw': 'yUTTGOBIUIRXFLdXmPmFGA',
    '_CgIO8a_dKa_WNNUSWlA2A': 'QacaZo3vrtz5vlkyE9Z3bA'
};

function seedPasswordCredentialId(
    identityId: string,
): string {
    const id = SEED_PASSWORD_CREDENTIAL_BY_IDENTITY[
        identityId
    ];
    if (id === undefined) {
        throw new Error(
            'no seed credential id for identity',
        );
    }
    return id;
}

type CredentialRecipient = {
    readonly identityId: string;
    readonly email: string;
};

type PasswordHasher = (
    plaintext: string,
) => Promise<string>;

interface SeedCredentialPlan {
    readonly humans: readonly {
        readonly id: string;
        readonly identityId: string;
        readonly username: string;
        readonly password: string;
        readonly secret: string;
    }[];
}

async function hashSeedCredentials(
    recipients: readonly CredentialRecipient[],
    hash: PasswordHasher,
): Promise<SeedCredentialPlan> {
    const humans = await Promise.all(
        recipients.map(async (recipient) => {
            const password = generatePassword();
            return {
                id: seedPasswordCredentialId(
                    recipient.identityId),
                identityId: recipient.identityId,
                username: recipient.email,
                password,
                secret: await hash(password),
            };
        }));
    return { humans };
}

// Pass 2's last wave: the credential documents, through
// the op every live PUT identities/:id/credentials/:cid
// rides.
async function postSeedCredentialsIn(
    adapter: DbAdapter,
    plan: SeedCredentialPlan,
    credentialPairs: ReadonlyMap<string, MessagePair>,
): Promise<void> {
    await Promise.all(
        plan.humans.map((cred) =>
            postIdentityCredentialDocumentOp(
                adapter,
                cred.id,
                identityCredentialSeedBody(
                    cred.identityId, 'password',
                ),
                SYSTEM_MEMBER_ID,
                requireMessagePair(
                    credentialPairs,
                    seedMessagePairKey(
                        'identities/:id/credentials/:cid',
                        cred.id,
                    ),
                ),
            )),
    );
}

function revealedCredentials(
    plan: SeedCredentialPlan,
): SeededCredentials {
    return {
        identities: plan.humans.map((cred) => ({
            identityId: cred.identityId,
            username: cred.username,
            password: cred.password,
        })),
    };
}

export { OBJECTIVE_SEEDS };

export type PostMockDataLoadOptions = {
    readonly hashPassword?: PasswordHasher;
};

// A rehearsed seed and the sign-ins it minted. The
// plaintexts leave only after the landing commits.
export interface RehearsedSeed {
    readonly rehearsal: SeedRehearsal;
    readonly credentials: SeededCredentials;
}

// Pass 2's input for the mock-data seed: the pass-1 message
// pairs, keyed as requireMessagePair reads them, the
// invitation grant's, the instance chain's, and the waiting
// work orders' own live-op inputs (Decision 8), and the
// seed's shared requestAt.
export interface MockDataSeedInput {
    readonly messagePairs: ReadonlyMap<string, MessagePair>;
    readonly invitation: InvitationSeedInput;
    readonly instanceChain: InstanceChainSeedInput;
    readonly workOrderInstances:
        readonly InstanceBindingSeedInput[];
    readonly requestAt: string;
}

// Hash, form, and rehearse (Sequence, steps 1 to 3). The
// live ops run on scratch memory; nothing touches the
// target.
export async function rehearseMockData(
    options?: PostMockDataLoadOptions,
): Promise<RehearsedSeed> {
    const credentials = await hashSeedCredentials(
        [
            ...buildMembers(),
            buildUnaffiliatedIdentity(),
        ].map((member) => ({
            identityId: member.id,
            email: member.email,
        })),
        options?.hashPassword ?? hashPassword,
    );
    const seedRunId = generateIdentifier();
    const requestAt = nowUtc();
    const messagePairs =
        await formMockDataMessagePairs(requestAt);
    const credentialPairs =
        await formSeedCredentialMessagePairs(
            credentials.humans, requestAt,
        );
    const input: MockDataSeedInput = {
        messagePairs,
        invitation: formInvitationSeedInput(requestAt),
        instanceChain:
            await formInstanceChainSeedInput(requestAt),
        workOrderInstances:
            await formWorkOrderInstanceSeedInputs(requestAt),
        requestAt,
    };
    const statements = await rehearse(
        new MemoryStorageBackend(),
        async (db) => {
            await postMockDataLoadIn(db, input);
            await postSeedCredentialsIn(
                db, credentials, credentialPairs,
            );
        },
    );
    return {
        rehearsal: { seedRunId, statements },
        credentials: revealedCredentials(credentials),
    };
}

// Plan and land (steps 4 and 5) in one transaction
// beneath the adapter. The caller reveals the sign-ins
// after this resolves.
export async function postMockDataLoad(
    adapter: BackedDbAdapter,
    options?: PostMockDataLoadOptions,
): Promise<LandedSeed> {
    const seed = await rehearseMockData(options);
    const rootPairHashHex = await postSeedLanding(
        adapter.backend, seed.rehearsal,
    );
    return { ...seed.credentials, rootPairHashHex };
}

// Seat types in Stark, as the fence hands a handler its
// roles (api/api.ts).
function starkRolesOf(identityId: Id): readonly string[] {
    return [seededMembershipTypeOf(identityId)];
}

// The instance a seeded work order binds, through the live
// PATCH create.
async function postSeedInstanceIn(
    adapter: DbAdapter,
    binding: InstanceBindingSeedInput,
): Promise<void> {
    await postInstancePatchOp(
        adapter,
        [STARK_ORGANIZATION, SEED_RECORD_TYPE_ID,
            binding.instanceId],
        { set: [] },
        SYSTEM_MEMBER_ID,
        binding.create,
        STARK_ORGANIZATION,
        [],
    );
}

async function requireWorkOrderHeadIn(
    adapter: DbAdapter,
    workOrderId: Id,
): Promise<VisiblePair> {
    const head = await workOrderHeadFor(
        adapter, STARK_ORGANIZATION, workOrderId,
    );
    if (head === null) {
        throw new Error('a seeded work order has no head');
    }
    return head.pair;
}

// A seeded binding through the live op, naming the head it
// read; the op reads the flow's record joins.
async function postSeedBindingIn(
    adapter: DbAdapter,
    binding: InstanceBindingSeedInput,
    requestAt: string,
): Promise<void> {
    const head = await requireWorkOrderHeadIn(
        adapter, binding.workOrderId,
    );
    await postWorkOrderBindingOp(
        adapter,
        binding.workOrderId,
        {
            instance_id: binding.instanceId,
            record_type_id: SEED_RECORD_TYPE_ID,
        },
        SYSTEM_MEMBER_ID,
        STARK_ORGANIZATION,
        starkRolesOf(SYSTEM_MEMBER_ID),
        await formInstanceBindingSeedPair(
            binding, head.id, requestAt,
        ),
    );
}

// A value-bearing move through the live op, with both tags
// taken from the heads it read: the work order's, then the
// instance's.
async function postValueBearingTransitionIn(
    adapter: DbAdapter,
    transition: InstanceTransitionSeedInput,
    requestAt: string,
): Promise<void> {
    const workOrder = await requireWorkOrderHeadIn(
        adapter, WO01_ID,
    );
    const instance = await adapter.messagePairs.getHeadPair(
        instancesUriPrefix(
            STARK_ORGANIZATION, SEED_RECORD_TYPE_ID,
        ),
        SEED_INSTANCE_ID,
    );
    if (instance === null) {
        throw new Error('the seed instance has no head');
    }
    await postWorkOrderTransitionOp(
        adapter,
        WO01_ID,
        transitionSeedBody(transition.event),
        transition.event.member_id,
        STARK_ORGANIZATION,
        starkRolesOf(transition.event.member_id),
        await formInstanceTransitionSeedPair(
            transition, [workOrder.id, instance.id], requestAt,
        ),
    );
}

// Each work order's trace is one chain in (at, id) order: a
// transition lands a version, so no wave holds two writers
// of one document (Interpretation R). Chains run one after
// another, in the traces' own order, so a re-seed under
// fixed pins draws the same ids and stamps. Each starts at
// its trace's third event: the create carries the first two.
// WO01 binds before its first value-bearing move, and those
// moves ride the live op.
async function postWorkOrderChainsIn(
    adapter: DbAdapter,
    messagePairs: ReadonlyMap<string, MessagePair>,
    chain: InstanceChainSeedInput,
    requestAt: string,
    traces: ReadonlyMap<Id, readonly StateEntity[]>,
): Promise<void> {
    const valueBearing = new Map([
        [chain.review.event.id, chain.review],
        [chain.complete.event.id, chain.complete],
    ]);
    for (const trace of traces.values()) {
        const ordered = trace.slice(2);
        const firstValueBearing = ordered.find(
            (event) => valueBearing.has(event.id),
        );
        for (const event of ordered) {
            const transition = valueBearing.get(event.id);
            if (transition !== undefined) {
                if (event === firstValueBearing) {
                    await postSeedBindingIn(
                        adapter, chain.binding, requestAt,
                    );
                }
                await postValueBearingTransitionIn(
                    adapter, transition, requestAt,
                );
                continue;
            }
            await postSeedWorkOrderTransitionOp(
                adapter,
                STARK_ORGANIZATION,
                event.entity_id,
                transitionSeedBody(event),
                event.member_id,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'work-orders/:id/transition', event.id,
                    ),
                ),
            );
        }
    }
}

async function postMockDataLoadIn(
    adapter: DbAdapter,
    input: MockDataSeedInput,
): Promise<void> {
    const messagePairs = input.messagePairs;
    const members = buildMembers();
    const aiMembers = buildAiMembers();
    const unaffiliated = buildUnaffiliatedIdentity();

    // The organizations first: a seat's write refuses an
    // organization with no document. Phase Final Task 2:
    // organizations ROW half stripped — message-plane only
    // (seededOrganizationBody still shapes the pair body in
    // seed-message-pairs.ts).
    await Promise.all(
        [STARK_ORGANIZATION, ORGANIZATION_TWO].map(
            (organization) => postOrganizationDocumentOp(
                adapter,
                [organization],
                seededOrganizationBody(organization),
                SYSTEM_MEMBER_ID,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'organizations/:id', organization,
                    ),
                ),
            )),
    );

    await Promise.all([
        ...members.flatMap((member, index) => {
            const organizations = seatOrganizationsOf(
                member.id, index,
            );
            return [
                ...organizations.map((organization, n) => {
                    const type = seededMembershipTypeOf(
                        member.id,
                    );
                    const name = membershipNameOf(
                        organization, member.id,
                    );
                    const messagePair = requireMessagePair(
                        messagePairs,
                        seedMessagePairKey(
                            MEMBERSHIP_ITEM_ROUTE,
                            member.id + '-' + n,
                        ),
                    );
                    return putInvitationOnOrganizationNest(
                        adapter,
                        [organization, name],
                        membershipSeedBody(
                            organization, member.id, type,
                        ),
                        SYSTEM_MEMBER_ID,
                        messagePair,
                        organization,
                        ['admin'],
                        messagePair.requestAt,
                        messagePair.operationId,
                    );
                }),
                postIdentityDocumentOp(
                    adapter,
                    member.id,
                    identityPersonSeedBody(),
                    SYSTEM_MEMBER_ID,
                    requireMessagePair(
                        messagePairs,
                        seedMessagePairKey(
                            'identities/:id', member.id,
                        ),
                    ),
                ),
                postIdentityPiiDocumentOp(
                    adapter,
                    member.id,
                    humanMemberPiiSeedBody(member),
                    SYSTEM_MEMBER_ID,
                    requireMessagePair(
                        messagePairs,
                        seedMessagePairKey(
                            'identities/:id/pii', member.id,
                        ),
                    ),
                ),
            ];
        }),
        ...aiMembers.map((m) => {
            const messagePair = requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    MEMBERSHIP_ITEM_ROUTE, m.id + '-0',
                ),
            );
            return putInvitationOnOrganizationNest(
                adapter,
                [
                    STARK_ORGANIZATION,
                    membershipNameOf(STARK_ORGANIZATION, m.id),
                ],
                membershipSeedBody(
                    STARK_ORGANIZATION, m.id, 'member',
                ),
                SYSTEM_MEMBER_ID,
                messagePair,
                STARK_ORGANIZATION,
                ['admin'],
                messagePair.requestAt,
                messagePair.operationId,
            );
        }),
        postIdentityDocumentOp(
            adapter,
            SYSTEM_MEMBER_ID,
            identityDocumentBodyOf('service'),
            SYSTEM_MEMBER_ID,
            requireMessagePair(
                messagePairs,
                seedMessagePairKey('identities/:id', SYSTEM_MEMBER_ID),
            ),
        ),
        ...aiMembers.map((m) =>
            postIdentityDocumentOp(
                adapter,
                m.id,
                identityDocumentBodyOf('service'),
                SYSTEM_MEMBER_ID,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey('identities/:id', m.id),
                ),
            )),
        postIdentityDocumentOp(
            adapter,
            unaffiliated.id,
            identityPersonSeedBody(),
            SYSTEM_MEMBER_ID,
            requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'identities/:id', unaffiliated.id,
                ),
            ),
        ),
        postIdentityPiiDocumentOp(
            adapter,
            unaffiliated.id,
            humanMemberPiiSeedBody(unaffiliated),
            SYSTEM_MEMBER_ID,
            requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'identities/:id/pii', unaffiliated.id,
                ),
            ),
        ),
    ]);

    // The default-organization, invitation, profile, and
    // member PII handlers read the seats, identities, and PII
    // wave 1 lands (Decision 8).
    await Promise.all([
        ...members.flatMap((member, index) => {
            const organizations = seatOrganizationsOf(
                member.id, index,
            );
            return organizations.flatMap((organization, n) => {
                const seat = [
                    organization,
                    membershipNameOf(organization, member.id),
                ];
                const profilePair = requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        PROFILE_ROUTE_PATTERN,
                        member.id + '-' + n,
                    ),
                );
                const memberPiiPair = requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
                        member.id + '-' + n,
                    ),
                );
                return [
                    putMembershipProfile(
                        adapter,
                        seat,
                        membershipProfileSeedBody(member, organization),
                        SYSTEM_MEMBER_ID,
                        profilePair,
                        organization,
                        ['admin'],
                        profilePair.requestAt,
                        profilePair.operationId,
                    ),
                    putMemberPii(
                        adapter,
                        seat,
                        memberPiiSeedBody(member, organization),
                        SYSTEM_MEMBER_ID,
                        memberPiiPair,
                        organization,
                        ['admin'],
                        memberPiiPair.requestAt,
                        memberPiiPair.operationId,
                    ),
                ];
            });
        }),
        ...members.map((member, index) =>
            putIdentityDefaultOrganization(
                adapter,
                [member.id],
                defaultOrganizationSeedBody(
                    memberPrimaryOrganization(
                        member.id, index,
                    ),
                ),
                member.id,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'identities/:id/default-organization',
                        member.id,
                    ),
                ),
            )),
        postSeedInvitation(
            adapter,
            [input.invitation.organization],
            input.invitation.body,
            input.invitation.inviterId,
            undefined,
            input.invitation.organization,
            ['admin'],
            input.invitation.requestAt,
            input.invitation.operationId,
            input.invitation.received,
        ),
    ]);

    // Role grants retired: membership `type` (admin for
    // current, member otherwise) seeds privilege; mint
    // bakes claim roles from those memberships.

    const ideas = buildIdeas();

    // Each seeded idea's genesis row drives
    // postIdeaDocumentOp below, so the seed writes exactly as
    // the genesis case of PUT /ideas/:id does (create is just
    // the head-absent case of the document PUT). Driving the
    // op below the org fence, the unscoped store stamps
    // nothing, so organization_id rides in the seed body
    // instead of the (route-only) omission. ideaGenesis is
    // imported from seed-message-pairs.ts — pass 1 there needs
    // the SAME array to form each idea's pair before the
    // rehearsal's writes.
    const ideaGenesisById = new Map(
        ideaGenesis.map(g => [g.entityId, g]),
    );

    await Promise.all(
        ideas.map((idea, i) => {
            const genesis = ideaGenesisById.get(idea.id)!;
            return postIdeaDocumentOp(
                adapter,
                idea.id,
                ideaSeedBody(idea, genesis.state, i),
                genesis.memberId,
                requireMessagePair(
                    messagePairs, seedMessagePairKey('ideas', idea.id),
                ),
            );
        }),
    );

    const projects = buildProjects();

    // Each seeded project's genesis row drives
    // postProjectDocumentOp below exactly as ideas drive
    // through postIdeaDocumentOp above. Driving the op below
    // the org fence, the unscoped store stamps nothing, so
    // organization_id rides in the seed body instead of the
    // (route-only) omission. projectGenesis (including the
    // org-2 override's own row) is imported from
    // seed-message-pairs.ts — pass 1 there needs the SAME array
    // to form each project's pair before the rehearsal's
    // writes. projectOrg2 extends projects[0] under organization
    // 'BBjWJsjYIDkTRKIIPrzWRw' —
    // the SAME construction pass 1 uses, so a seeded pair can
    // never drift from what this write actually stores.
    const projectGenesisById = new Map(
        projectGenesis.map(g => [g.entityId, g]),
    );

    await Promise.all(
        [...projects, projectOrg2(projects)].map(project => {
            const genesis =
                projectGenesisById.get(project.id)!;
            const organization = projectOrganizationFor(project);
            return postProjectDocumentOp(
                adapter,
                project.id,
                projectSeedBody(
                    project, genesis.state, organization,
                ),
                genesis.memberId,
                requireMessagePair(
                    messagePairs, seedMessagePairKey('projects', project.id),
                ),
            );
        }),
    );

    const mockFlows = buildFlows();

    // The normalized graph truth (F-131): each flow's authored
    // graph literal decomposed into relation rows. These ARE the
    // graph — the GET handlers reassemble it from them; the flow
    // row stores no blob.
    const flowRelations = buildFlowGraphRelations(
        mockFlows, MOCK_SEED_TIMESTAMP,
    );

    // One state event per seeded flow — the
    // creation moment of each flow on the states
    // log. Tier 2.3 retires FlowEntity.created_at
    // / updated_at; the log IS the truth. Events
    // are authored by SYSTEM_MEMBER_ID at the
    // shared wfTimestamp moment. Driven through
    // postFlowCreationOp below, alongside each
    // flow's row and graph delta. flowStateEvents is
    // imported from seed-message-pairs.ts — pass 1
    // there needs the SAME array to form each flow's
    // pair before the rehearsal's writes.
    const flowStateEventByFlowId = new Map(
        flowStateEvents.map(e => [e.entity_id, e]),
    );

    // Records: app-global data shapes that flows
    // bind to. Customer Profile carries the
    // company-info attributes referenced by the
    // Customer Onboarding Data Capture and Review
    // nodes, and is multi-bound to Lead-to-Close.
    // Project Brief carries the idea-shape
    // attributes referenced by Fusion Angle Flow's
    // Describe-problem and Solution nodes.
    const mockRecords = buildRecords();

    const mockRecordAttributes = buildRecordAttributes();

    // mockFlowRecords (the flow-record join rows) is imported
    // from seed-message-pairs.ts — pass 1 there needs the SAME
    // array to form each join's pair before the rehearsal's
    // writes.

    // One genesis row per seeded Record: its initial
    // state and the member credited with creating it.
    // Phase Final Task 2: records + record_attributes +
    // flow_records ROW halves stripped — seed drives
    // through postRecordWriteOp / postFlowRecordDocumentOp
    // (pairs + states.postEvent only). recordGenesis
    // is imported from seed-message-pairs.ts — pass 1
    // there needs the SAME array to form each record's
    // pair before the rehearsal's writes.
    const recordGenesisById = new Map(
        recordGenesis.map(g => [g.entityId, g]),
    );

    const mockWorkOrders = buildWorkOrders();

    const mockFlowWorkOrders = buildFlowWorkOrderJoins();

    const mockStateEvents = buildWorkOrderStateEvents();

    // mockProjectFlows is imported from
    // seed-message-pairs.ts — pass 1 there needs the SAME
    // array to form each flow's pair before the rehearsal's
    // writes.

    const leadToCloseData = buildLeadToCloseWorkload();

    await Promise.all([
        // Store only the flow's scalar fields — the authored
        // graph literal is the relation-seed input, decomposed
        // by postFlowCreationOp's graphDelta below — never a
        // stored column. Each of the four mockFlows carries a
        // project_flows join row (mockProjectFlows), so all
        // four drive through the op; seed-flow-org2 (below)
        // has no project link, so it drives through
        // postFlowDocumentOp instead (Task 6).
        ...mockFlows.map(flow => {
            const event = flowStateEventByFlowId.get(flow.id)!;
            const projectFlow = mockProjectFlows.find(
                pf => pf.flow_id === flow.id,
            )!;
            // Task 5: create threads the triple — the operation
            // message pair plus its two synthesized siblings,
            // each pre-formed in pass 1 under its own
            // deterministic key (seed-message-pairs.ts).
            const flowMessagePairs: FlowCreationMessagePairs = {
                operation: requireMessagePair(
                    messagePairs, seedMessagePairKey('flows', flow.id),
                ),
                document: requireMessagePair(
                    messagePairs, seedMessagePairKey('flows/:id', flow.id),
                ),
                join: requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'projects/:id/flows/:pfid',
                        projectFlow.id,
                    ),
                ),
            };
            return postFlowCreationOp(
                adapter,
                flowSeedBody(
                    flow, event, projectFlow, flowRelations,
                ),
                event.member_id,
                flowMessagePairs,
            );
        }),
        // Organization 'BBjWJsjYIDkTRKIIPrzWRw' owns a small, self-contained
        // slice so each
        // org owns at least one project (postProjectDocumentOp
        // above seeds projectOrg2) and flow. The whole
        // work-order graph stays in org 'AjdvjuECVZEgZoFajaIEkg', so org
        // 'BBjWJsjYIDkTRKIIPrzWRw' gets a
        // work-order-free flow and a flow-free project — no
        // cross-org coupling. seed-flow-org2 has no
        // project_flows join row, so it drives through
        // postFlowDocumentOp (Task 6) instead of
        // postFlowCreationOp, which requires one.
        postFlowDocumentOp(
            adapter,
            seedIdentifier('seed-flow-org2'),
            flowOrg2SeedBody(),
            SYSTEM_MEMBER_ID,
            requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'flows/:id',
                    seedIdentifier('seed-flow-org2'),
                ),
            ),
            ORGANIZATION_TWO,
        ),
    ]);

    const ideaSubmissions = buildIdeaSubmissions();

    const workOrderTraces = seedWorkOrderTraces([
        ...mockStateEvents, ...leadToCloseData.stateEvents,
    ]);
    const joinByWorkOrder = new Map([
        ...mockFlowWorkOrders,
        ...leadToCloseData.flowWorkOrders,
    ].map((join) => [join.work_order_id, join]));

    await Promise.all([
        ...ideaSubmissions.map(r =>
            postIdeaSubmissionOp(
                adapter,
                r.id,
                ideaSubmissionSeedBody(r),
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey('idea-submissions', r.id),
                ),
            ),
        ),
        ...aiMembers.map(m => {
            const { id: _id, ...fields } = m;
            return postAiAgentDocumentOp(
                adapter,
                m.id,
                fields,
                SYSTEM_MEMBER_ID,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'organizations/:id/ai-agents/:id', m.id,
                    ),
                ),
            );
        }),
        ...mockRecords.map((r, i) => {
            const genesis = recordGenesisById.get(r.id)!;
            const attributes = mockRecordAttributes.filter(
                a => a.record_id === r.id,
            );
            // The bundle assembled from per-pair requireMessagePair
            // lookups (Phase 6 Task 4) — the FlowCreationMessagePairs
            // assembly precedent above, generalized from fixed
            // cardinality 3 to 1+1+N: the operation and document
            // pairs each resolve by their own deterministic key,
            // one attribute-PUT pair per seeded attribute, and
            // an empty attributeDeletes (the seed never removes
            // an attribute it just created).
            const recordMessagePairs: RecordWriteMessagePairs = {
                operation: requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        RECORD_TYPES_COLLECTION_PATTERN,
                        r.id,
                    ),
                ),
                document: requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        RECORD_TYPE_DETAIL_PATTERN, r.id,
                    ),
                ),
                attributePuts: attributes.map(a =>
                    requireMessagePair(
                        messagePairs,
                        seedMessagePairKey(
                            ATTRIBUTE_DETAIL_PATTERN, a.id,
                        ),
                    ),
                ),
                attributeDeletes: [],
            };
            return postRecordWriteOp(
                adapter,
                recordSeedBody(r, i, genesis.state, attributes),
                genesis.memberId,
                recordMessagePairs,
            );
        }),
    ]);

    // One at a time, in list order: ids and stamps repeat under pins.
    // Before the flow-record joins below: the create requires an
    // instance once its flow names a record type, so a seeded
    // work order is born unbound only while no join exists. WO01
    // and the work orders left waiting at a step that takes
    // values are bound afterwards, through the live op.
    for (const wo of [
        ...mockWorkOrders,
        ...leadToCloseData.workOrders,
    ]) {
        const trace = workOrderTraces.get(wo.id)!;
        await postWorkOrderCreationOp(
            adapter,
            workOrderCreateSeedBody(
                wo, joinByWorkOrder.get(wo.id)!, trace,
            ),
            trace[0]!.member_id,
            requireMessagePair(
                messagePairs,
                seedMessagePairKey('work-orders', wo.id),
            ),
            STARK_ORGANIZATION,
            starkRolesOf(trace[0]!.member_id),
        );
    }

    // Bindings probe their record inside the write gate
    // (postFlowRecordDocumentOp), so the records above must
    // have landed first — a second wave, not a spread into
    // the first.
    await Promise.all(
        mockFlowRecords.map(r =>
            postFlowRecordDocumentOp(
                adapter,
                r.id,
                flowRecordJoinSeedBody(r),
                SYSTEM_MEMBER_ID,
                flowRecordOrganizationFor(r),
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(
                        'flows/:id/records/:frid', r.id,
                    ),
                ),
            ),
        ),
    );
    await postSeedInstanceIn(adapter, input.instanceChain.binding);
    await postWorkOrderChainsIn(
        adapter,
        messagePairs,
        input.instanceChain,
        input.requestAt,
        workOrderTraces,
    );
    // After its trace, so the binding latches the head the
    // work order rests at. One at a time, in list order.
    for (const binding of input.workOrderInstances) {
        await postSeedInstanceIn(adapter, binding);
        await postSeedBindingIn(adapter, binding, input.requestAt);
    }

    // A score or revision author is always a member of the
    // scored entity's org. Seed authors from that org ONLY:
    // picking across orgs produced authors outside the
    // org-scoped roster, and memberName (strict by design)
    // then threw when the project-history modal resolved them.
    //
    // The STARK-org objective revisions' author cannot read
    // memberships back in the rehearsal: its pair was already
    // formed before the rehearsal's writes (pass 1, before any
    // membership row existed to read back), so pass 2 must pick
    // from the SAME pure pool pass 1 used — see
    // humanMemberPoolsByOrganization's doc comment for why the
    // two are proven to agree. The baseline/actual-score
    // deferral below (buildSeedScoreRows) draws from this SAME
    // pool now too — the former memberFor DB-read done in the
    // rehearsal retired once its pick moved onto
    // pickHumanMember (Phase 7 Task 5).
    // Phase Final Task 2: objectives + objective_revisions
    // ROW halves stripped — seed drives through
    // postObjectiveCreationOp (pairs only).
    const objectiveMemberPools =
        humanMemberPoolsByOrganization(members);
    for (const seed of OBJECTIVE_SEEDS) {
        const memberId = pickHumanMember(
            objectiveMemberPools, STARK_ORGANIZATION,
            `${seed.id}:revision`,
        );
        // Create threads the triple — the operation message
        // pair plus its two synthesized siblings (document,
        // revision), each pre-formed in pass 1 under its own
        // deterministic key (seed-message-pairs.ts) — fixed
        // 1+1+1. The revision id is recomputed identically to
        // objectiveSeedBody's own construction (deterministic).
        const revisionId = seedIdentifier(
            `${seed.id}:${MOCK_SEED_TIMESTAMP}`,
        );
        const objectiveMessagePairs: ObjectiveCreationMessagePairs = {
            operation: requireMessagePair(
                messagePairs, seedMessagePairKey('objectives', seed.id),
            ),
            document: requireMessagePair(
                messagePairs, seedMessagePairKey('objectives/:id', seed.id),
            ),
            revision: requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'objectives/:id/revisions/:rid', revisionId,
                ),
            ),
        };
        await postObjectiveCreationOp(
            adapter,
            objectiveSeedBody(
                seed, STARK_ORGANIZATION, memberId,
            ),
            objectiveMessagePairs,
        );
    }

    // Organization 'BBjWJsjYIDkTRKIIPrzWRw' owns one objective so each org
    // owns
    // at least one (message plane only after Task 2 strip).
    const org2RevisionId = seedIdentifier(
        `${ORGANIZATION_TWO_OBJECTIVE.id}:${MOCK_SEED_TIMESTAMP}`,
    );
    await postObjectiveCreationOp(
        adapter,
        objectiveSeedBody(
            ORGANIZATION_TWO_OBJECTIVE, ORGANIZATION_TWO,
            SYSTEM_MEMBER_ID,
        ),
        {
            operation: requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'objectives', ORGANIZATION_TWO_OBJECTIVE.id,
                ),
            ),
            document: requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'objectives/:id',
                    ORGANIZATION_TWO_OBJECTIVE.id,
                ),
            ),
            revision: requireMessagePair(
                messagePairs,
                seedMessagePairKey(
                    'objectives/:id/revisions/:rid',
                    org2RevisionId,
                ),
            ),
        },
    );

    // The baseline/actual-score rows — hoisted VERBATIM into a
    // pure builder (Phase 7 Task 5) so pass 1 (seed-message-
    // pairs.ts) forms each row's message pair before the
    // rehearsal's writes, the SAME split every other seeded
    // family already uses. buildScoreSeedProjects resolves each
    // project's organization_id/state PURELY (never a DB read
    // back). This closes the scores half of the Phase 0 seed
    // deferral WHOLE — baselines AND actuals — one document
    // message pair per row, driven through
    // postBaselineScoreDocumentOp / postActualScoreDocumentOp
    // exactly as every other seeded family drives through
    // its own extracted op.
    const baselineScorePattern =
        'projects/:id/objective-baseline-scores/:sid';
    const actualScorePattern =
        'projects/:id/objective-actual-scores/:sid';
    const scoreRows = buildSeedScoreRows(
        buildScoreSeedProjects(), objectiveMemberPools, now,
    );
    await Promise.all([
        ...scoreRows.baselines.map(row =>
            postBaselineScoreDocumentOp(
                adapter, row.id, row.fields,
                row.fields.member_id,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(baselineScorePattern, row.id),
                ),
            )),
        ...scoreRows.actuals.map(row =>
            postActualScoreDocumentOp(
                adapter, row.id, row.fields,
                row.fields.member_id,
                requireMessagePair(
                    messagePairs,
                    seedMessagePairKey(actualScorePattern, row.id),
                ),
            )),
    ]);
}

export async function rehearseBootstrap(
    options?: PostMockDataLoadOptions,
): Promise<RehearsedSeed> {
    const bootstrapEmail =
        bootstrapCurrentMemberPiiBody()['email'];
    if (typeof bootstrapEmail !== 'string') {
        throw new Error('bootstrap PII body lacks email');
    }
    const credentials = await hashSeedCredentials(
        [{
            identityId: 'XXZruirZyAOoRpNxaDnpSA',
            email: bootstrapEmail,
        }],
        options?.hashPassword ?? hashPassword,
    );
    const seedRunId = generateIdentifier();
    const requestAt = nowUtc();
    const bootstrap =
        await formBootstrapMessagePair(requestAt);
    const credentialPairs =
        await formSeedCredentialMessagePairs(
            credentials.humans, requestAt,
        );
    const statements = await rehearse(
        new MemoryStorageBackend(),
        async (db) => {
            await postBootstrapIn(
                db,
                bootstrap.identityMessagePair,
                bootstrap.membershipMessagePair,
                bootstrap.piiMessagePair,
                bootstrap.profileMessagePair,
                bootstrap.memberPiiMessagePair,
                bootstrap.systemIdentityMessagePair,
                bootstrap.defaultOrganizationMessagePair,
                bootstrap.organizationMessagePair,
            );
            await postSeedCredentialsIn(
                db, credentials, credentialPairs,
            );
        },
    );
    return {
        rehearsal: { seedRunId, statements },
        credentials: revealedCredentials(credentials),
    };
}

export async function postBootstrap(
    adapter: BackedDbAdapter,
    options?: PostMockDataLoadOptions,
): Promise<LandedSeed> {
    const seed = await rehearseBootstrap(options);
    const rootPairHashHex = await postSeedLanding(
        adapter.backend, seed.rehearsal,
    );
    return { ...seed.credentials, rootPairHashHex };
}

export async function postBootstrapIn(
    adapter: DbAdapter,
    identityMessagePair: MessagePair,
    membershipMessagePair: MessagePair,
    piiMessagePair: MessagePair,
    profileMessagePair: MessagePair,
    memberPiiMessagePair: MessagePair,
    systemIdentityMessagePair: MessagePair,
    defaultOrganizationMessagePair: MessagePair,
    organizationMessagePair: MessagePair,
): Promise<void> {
    // The organization first: its seat's write refuses an
    // organization with no document.
    await postOrganizationDocumentOp(
        adapter,
        [STARK_ORGANIZATION],
        seededOrganizationBody(STARK_ORGANIZATION),
        SYSTEM_MEMBER_ID,
        organizationMessagePair,
    );
    await Promise.all([
        postIdentityDocumentOp(
            adapter,
            SYSTEM_MEMBER_ID,
            identityDocumentBodyOf('service'),
            SYSTEM_MEMBER_ID,
            systemIdentityMessagePair,
        ),
        postIdentityDocumentOp(
            adapter,
            'XXZruirZyAOoRpNxaDnpSA',
            identityPersonSeedBody(),
            SYSTEM_MEMBER_ID,
            identityMessagePair,
        ),
        putInvitationOnOrganizationNest(
            adapter,
            [
                STARK_ORGANIZATION,
                membershipNameOf(
                    STARK_ORGANIZATION,
                    'XXZruirZyAOoRpNxaDnpSA',
                ),
            ],
            membershipSeedBody(
                STARK_ORGANIZATION,
                'XXZruirZyAOoRpNxaDnpSA',
                'admin',
                membershipMessagePair.requestAt,
            ),
            SYSTEM_MEMBER_ID,
            membershipMessagePair,
            STARK_ORGANIZATION,
            ['admin'],
            membershipMessagePair.requestAt,
            membershipMessagePair.operationId,
        ),
        postIdentityPiiDocumentOp(
            adapter, 'XXZruirZyAOoRpNxaDnpSA'
                , bootstrapCurrentMemberPiiBody(),
            SYSTEM_MEMBER_ID, piiMessagePair,
        ),
    ]);
    // The profile reads the seat and the identity above.
    await putMembershipProfile(
        adapter,
        [
            STARK_ORGANIZATION,
            membershipNameOf(
                STARK_ORGANIZATION, 'XXZruirZyAOoRpNxaDnpSA',
            ),
        ],
        bootstrapCurrentProfileBody(),
        SYSTEM_MEMBER_ID,
        profileMessagePair,
        STARK_ORGANIZATION,
        ['admin'],
        profileMessagePair.requestAt,
        profileMessagePair.operationId,
    );
    // So does the seat's member PII.
    await putMemberPii(
        adapter,
        [
            STARK_ORGANIZATION,
            membershipNameOf(
                STARK_ORGANIZATION, 'XXZruirZyAOoRpNxaDnpSA',
            ),
        ],
        bootstrapCurrentMemberPiiBody(),
        SYSTEM_MEMBER_ID,
        memberPiiMessagePair,
        STARK_ORGANIZATION,
        ['admin'],
        memberPiiMessagePair.requestAt,
        memberPiiMessagePair.operationId,
    );
    await putIdentityDefaultOrganization(
        adapter,
        ['XXZruirZyAOoRpNxaDnpSA'],
        defaultOrganizationSeedBody(STARK_ORGANIZATION),
        'XXZruirZyAOoRpNxaDnpSA',
        defaultOrganizationMessagePair,
    );
}
