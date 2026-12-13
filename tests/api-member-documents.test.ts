import {
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { PUT } from './in-page-facade.ts';
import {
    memoryDbAdapter,
} from '../api/db-memory.ts';
import {
    DEV_TOKEN,
    organizationToken,
} from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { firstProviderModel } from './member-fixtures.ts';
import { nowUtc } from '../shared/types.ts';
import {
    documentFamilyWiring,
} from '../api/document-family.ts';
import {
    apiRequest,
} from './http-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { operationIdHeader } from
    './operation-id-header.ts';


// Members are a lifecycle-trio family (states-document
// retirement): PUT /members/:id carries {type} plus the trio
// (state/state_at/state_event_id). The old FREEZE-at-genesis
// refutation is RETIRED — its premise (a competing states/:id
// log) died with the document; documentLifecycleEvents' echo
// dedup by state_event_id is what keeps a re-put from minting
// a phantom transition.

const AT = '2026-01-01T00:00:00.000000Z';

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
    });
}

function memberEntityFields(type: 'human' | 'ai' | 'system'
= 'human') {
    return { type };
}

function memberFields(
    type: 'human' | 'ai' | 'system' = 'human',
    state = 'active',
    stateAt = AT,
    stateEventId = generateIdentifier(),
) {
    return {
        ...memberEntityFields(type),
        state,
        state_at: stateAt,
        state_event_id: stateEventId,
    };
}

function aiMemberFields() {
    return {
        name: 'Claude',
        description: '',
        skill_focus: '',
        model: firstProviderModel().id,
    };
}

function humanMemberFields() {
    return {
        title: 'Engineer',
        department: 'Product',
        strengths: [],
        team_dimensions: {},
    };
}

// -- 1. PUT members/:id is retired ---------------------------

Deno.test('PUT members/:id is retired 404', async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const token = await organizationToken();
    const res = await handleRequest(db, req(
        'PUT', '/members/nXdwGKWtevpvniAfAbiPFA', token, {
            type: 'human',
            state: 'active',
            state_at: nowUtc(),
            state_event_id: generateIdentifier(),
        },
    ));
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT members/:id with {type} alone is retired 404',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const token = await organizationToken();
    const res = await handleRequest(db, req(
        'PUT', '/members/nXmQQMgTtocYOzXpxijKBg', token,
        { type: 'human' },
    ));
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT members/:id outside alphabet is retired 404',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const token = await organizationToken();
    const res = await handleRequest(db, req(
        'PUT', '/members/nkcPXYSSUNrGJnmjSaxYig', token, {
            type: 'human',
            state: 'deleted',
            state_at: nowUtc(),
            state_event_id: generateIdentifier(),
        },
    ));
    assertStrictEquals(res.status, 404);
});

// -- 3. byte-identical resend (the E6 fast-path sibling pin) —
// LIVE routes only: members/:id and ai-members/:id. No
// equivalent exists for human-members/:id — it has no live PUT
// to resend against. ----------------------------------------

Deno.test('a PUT resend to retired members/:id is 404',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await assertRejects(
        () => PUT(
            db, 'members/' + generateIdentifier(), memberFields(),
            DEV_TOKEN,
            operationIdHeader()),
        Error,
        'Not found',
    );
});

Deno.test('a PUT resend to retired ai-members/:id is 404',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await assertRejects(
        () => PUT(
            db, 'ai-members/' + generateIdentifier(),
            aiMemberFields(), DEV_TOKEN,
            operationIdHeader()),
        Error,
        'Not found',
    );
});

Deno.test('leftover roster families have no document wiring',
() => {
    for (const family of [
        'members', 'ai-members', 'human-members',
        'memberships',
    ]) {
        assertStrictEquals(
            documentFamilyWiring(family), undefined,
            family,
        );
    }
});

Deno.test('stored PUT body members/:id route is retired',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const token = await organizationToken();
    const id = generateIdentifier();
    const at = '2026-01-01T00:00:00.000000Z';
    const ev = generateIdentifier();
    const body = memberFields('human', 'active', at, ev);
    const put = await handleRequest(
        db, req('PUT', '/members/' + id, token, body),
    );
    assertStrictEquals(put.status, 404);
});

Deno.test('stored PUT body equals aiMemberDocumentEntityOf'
+ ' route is retired',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const id = generateIdentifier();
    const body = aiMemberFields();
    const put = await handleRequest(
        db, req('PUT', '/ai-members/' + id, DEV_TOKEN, body),
    );
    assertStrictEquals(put.status, 404);
});

Deno.test('a PUT to retired human-members/:id is 404',
async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const put = await handleRequest(
        db,
        req(
            'PUT',
            '/human-members/fWFpBifFNXqlKbbxpCUcDw',
            DEV_TOKEN,
            humanMemberFields(),
        ),
    );
    assertStrictEquals(put.status, 404);
});
