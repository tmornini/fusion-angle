import { assert, assertStrictEquals } from '@std/assert';
import { TABLE_NAMES } from
    '../api/db.ts';
import {
    sqliteDbAdapter,
} from '../api/db-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';

// Phase Final Stage B Task 4: TABLE_NAMES shrinks as doomed
// tables delete. Pin permanent survivors and tables this
// commit just dropped.
Deno.test('TABLE_NAMES keeps the permanent survivors', () => {
    for (const name of [
        'fa_message_pairs',
    ] as const) {
        assert(
            TABLE_NAMES.includes(name),
            `TABLE_NAMES missing survivor ${name}`,
        );
    }
});

Deno.test(
    'TABLE_NAMES drops clients and ideas..objectives'
    + ' and roster',
    () => {
        for (const name of [
            'clients',
            'ideas',
            'idea_submissions',
            'projects',
            'project_flows',
            'project_objective_baseline_scores',
            'project_objective_actual_scores',
            'flows',
            'flow_versions',
            'flow_nodes',
            'flow_edges',
            'flow_node_members',
            'flow_node_attributes',
            'work_orders',
            'flow_work_orders',
            'state_field_values',
            'records',
            'record_attributes',
            'flow_records',
            'objectives',
            'objective_revisions',
            'members',
            'human_members',
            'ai_members',
            'memberships',
            'invitations',
            'identities',
            'identity_pii',
            'identity_credentials',
            'identity_token_revocations',
            'identity_default_organizations',
            'role_grants',
            'identity_providers',
            'organizations',
            'states',
        ] as const) {
            assert(
                !TABLE_NAMES.includes(name),
                `${name} still in TABLE_NAMES`,
            );
        }
    },
);

Deno.test('SqliteDbAdapter exposes message stores', async () => {
    const db = sqliteDbAdapter();
    await db.postSchemaCreation();
    const id = generateIdentifier();
    await db.messagePairs.append(id, await ledgerFields({
        id,
        path: '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/',
        name: '42',
        requester_identity_id: 'XXZruirZyAOoRpNxaDnpSA',
        method: 'PUT',
        response_at: '2026-01-01T00:00:00.000000Z',
        request: '{"kind":"request"}',
        response: '{"kind":"response"}',
        operation_id: '0123456789ABCDEFGHIJKw',
    }));
    const rows = await db.messagePairs.getAll();
    assertStrictEquals(rows.length, 2);
    assertStrictEquals(
        rows.some((row) => row.id === id),
        true,
    );
});
