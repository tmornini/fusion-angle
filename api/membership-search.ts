import type { DbAdapter } from './db.ts';
import type {
    AIAgentEntity,
    Id,
    ServiceEntity,
} from '../shared/types.ts';
import type { Route } from './routes.ts';
import {
    requireOrganization,
    withoutId,
} from './document-family.ts';
import { canonicalPath } from './message-pair.ts';
import {
    pickString,
    validateAiAgentDocumentBody,
    validateServiceDocumentBody,
} from './validators.ts';
import {
    matchingCollection,
    selectHeadsAtPath,
} from './head-reads.ts';
import { servedBodiesOf } from './member-names.ts';
import { asObject } from '../shared/json-assert.ts';

// What a served membership body joins to, each under the
// rule of the GET that serves it to this caller.
export interface MembershipSearchJoins {
    readonly agents: ReadonlyMap<Id, AIAgentEntity>;
    readonly services: ReadonlyMap<Id, ServiceEntity>;
}

// The memberships QUERY: the collection's own GET select,
// so its ?state= judge and its join are the GET's, then
// each membership matched on what it and its member's
// documents serve this caller.
export function withMembershipSearch(route: Route): Route {
    const select = route.select;
    if (select === undefined) {
        throw new Error('a membership search route has no select');
    }
    return {
        ...route,
        selectMatching: async (
            db, params, actor, organization, roles, query, text, requestAt,
        ) => {
            const [selection, joins] = await Promise.all([
                select(
                    db, params, actor, organization, roles, query,
                    requestAt,
                ),
                membershipSearchJoinsOf(
                    db, requireOrganization(organization),
                ),
            ]);
            return matchingCollection(selection, text, (body) =>
                membershipSearchFields(body, joins));
        },
    };
}

// Any member may GET the organization's ai-agents/:id and
// services/:id documents.
export async function membershipSearchJoinsOf(
    db: DbAdapter,
    organization: Id,
): Promise<MembershipSearchJoins> {
    const [agents, services] = await Promise.all([
        documentsAt(
            db, canonicalPath(organization, '/ai-agents/'),
            (body) => ({
                id: pickString(body, 'id'),
                ...validateAiAgentDocumentBody(withoutId(body))
                    .entity,
            }),
        ),
        documentsAt(
            db, canonicalPath(organization, '/services/'),
            (body) => ({
                id: pickString(body, 'id'),
                ...validateServiceDocumentBody(withoutId(body))
                    .entity,
            }),
        ),
    ]);
    return { agents, services };
}

// A membership's own fields, the joined member PII's name
// and email and the joined profile when the join served
// them (a removed member PII or profile, or a member PII
// H1 withholds, is not joined), and its member's AI or
// service document.
export function membershipSearchFields(
    body: Record<string, unknown>,
    joins: MembershipSearchJoins,
): readonly string[] {
    const identityId = pickString(body, 'identity_id');
    const agent = joins.agents.get(identityId);
    const service = joins.services.get(identityId);
    return [
        pickString(body, 'id'),
        identityId,
        pickString(body, 'identity_kind'),
        pickString(body, 'state'),
        pickString(body, 'type'),
        ...memberPiiFieldsOf(body),
        ...profileFieldsOf(body),
        ...(agent === undefined
            ? []
            : [
                agent.name, agent.description,
                agent.skill_focus, agent.model,
            ]),
        ...(service === undefined
            ? []
            : [service.name, service.description]),
    ];
}

// The joined member PII's name and email; its phone and
// bio are read, not searched.
function memberPiiFieldsOf(body: Record<string, unknown>): string[] {
    if (!('pii' in body)) return [];
    const pii = asObject(body['pii'], 'pii');
    return [pickString(pii, 'name'), pickString(pii, 'email')];
}

// The joined profile's title and department.
function profileFieldsOf(body: Record<string, unknown>): string[] {
    if (!('profile' in body)) return [];
    const profile = asObject(body['profile'], 'profile');
    return [
        pickString(profile, 'title'),
        pickString(profile, 'department'),
    ];
}

// A member document's id is its member's identity id.
async function documentsAt<T extends { readonly id: Id }>(
    db: DbAdapter,
    path: string,
    entityOf: (body: Record<string, unknown>) => T,
): Promise<ReadonlyMap<Id, T>> {
    return new Map(servedBodiesOf(
        await selectHeadsAtPath(db, path, 'stateless'),
    ).map((body) => {
        const entity = entityOf(body);
        return [entity.id, entity];
    }));
}
