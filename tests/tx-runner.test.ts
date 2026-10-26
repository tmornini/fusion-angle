import { assertStrictEquals } from '@std/assert';
import {
    SqliteBackend,
} from '../api/backend-sqlite.ts';
import { backendRunner, ambientRunner } from '../api/db.ts';
import { ledgerFields } from './ledger-row.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';

const PATH =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/';
const REQUESTER = 'XXZruirZyAOoRpNxaDnpSA';
const OPERATION = '0123456789ABCDEFGHIJKw';
const RESPONSE_AT = '2026-01-01T00:00:00.000000Z';

interface NamedRow {
    id: string;
    name: string;
}

Deno.test(
    'backendRunner opens a real backend transaction',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const id = generateIdentifier();
            const written = {
                id,
                ...await ledgerFields({
                    id,
                    path: PATH,
                    name: 'one',
                    requester_identity_id: REQUESTER,
                    method: 'PUT',
                    response_at: RESPONSE_AT,
                    request: '{"kind":"request"}',
                    response: '{"kind":"response"}',
                    operation_id: OPERATION,
                }),
            };
            const run = backendRunner(backend);
            await run('readwrite',
                tx => tx.append(written),
            );
            const got = await run('readonly',
                tx => tx.getById<NamedRow>(id),
            );
            assertStrictEquals(got!.name, 'one');
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'ambientRunner joins the open tx, ignoring its mode',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const id = generateIdentifier();
            const written = {
                id,
                ...await ledgerFields({
                    id,
                    path: PATH,
                    name: 'nine',
                    requester_identity_id: REQUESTER,
                    method: 'PUT',
                    response_at: RESPONSE_AT,
                    request: '{"kind":"request"}',
                    response: '{"kind":"response"}',
                    operation_id: OPERATION,
                }),
            };
            await backend.transaction('readwrite',
                async (outer) => {
                    const join = ambientRunner(outer);
                    // The declared 'readonly' mode is ignored:
                    // the outer tx is readwrite, so the put
                    // succeeds against the very same handle.
                    await join('readonly',
                        (inner) => {
                            assertStrictEquals(inner, outer);
                            return inner.append(written);
                        },
                    );
                },
            );
            const got = await backend.transaction('readonly',
                tx => tx.getById<NamedRow>(id),
            );
            assertStrictEquals(got!.name, 'nine');
        } finally {
            await backend.close();
        }
    },
);
