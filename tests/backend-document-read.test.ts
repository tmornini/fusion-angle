import { assertEquals } from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { HistoryEntityStore } from
    '../api/store-history-entity.ts';
import { backendRunner } from '../api/db.ts';
import { ledgerFields } from './ledger-row.ts';
import { encodeIdentifier } from
    '../shared/identifier.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';

function idByte(byte: number): string {
    const bytes = new Uint8Array(16);
    bytes[15] = byte;
    return encodeIdentifier(bytes);
}

async function pair(fields: {
    id: string,
    path?: string,
    name?: string,
    response_at?: string,
    method?: string,
    supersedes?: string,
}): Promise<MessagePairEntity> {
    return {
        id: fields.id,
        ...await ledgerFields({
            id: fields.id,
            path: fields.path ?? '/x/',
            name: fields.name ?? 'doc',
            requester_identity_id: 'fa_owner',
            method: fields.method ?? 'PUT',
            response_at: fields.response_at
                ?? '2026-01-01T00:00:00.000000Z',
            request: '',
            response: '',
            operation_id: idByte(9),
            ...(fields.supersedes === undefined
                ? {}
                : { supersedes: fields.supersedes }),
        }),
    };
}

const IDEA =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/';
const FLOW =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/';
const DOC = 'AjdvjuECVZEgZoFajaIEkg';
const OTHER = 'BBjWJsjYIDkTRKIIPrzWRw';
const EARLY = '2026-01-01T00:00:00.000001Z';
const LATER = '2026-01-01T00:00:00.000002Z';

Deno.test(
    'getDocumentHistory is path+name, ordered by at,id',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const earlyId = idByte(1);
            const laterId = idByte(2);
            const rows = [
                await pair({
                    id: laterId,
                    path: IDEA,
                    name: DOC,
                    response_at: LATER,
                    supersedes: earlyId,
                }),
                await pair({
                    id: earlyId,
                    path: IDEA,
                    name: DOC,
                    response_at: EARLY,
                }),
                await pair({
                    id: idByte(3),
                    path: IDEA,
                    name: OTHER,
                    response_at: EARLY,
                }),
                await pair({
                    id: idByte(4),
                    path: FLOW,
                    name: DOC,
                    response_at: EARLY,
                }),
            ];
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    for (const row of rows) {
                        await tx.append(row);
                    }
                },
            );
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getDocumentHistory<
                    MessagePairEntity
                >(IDEA, DOC),
            );
            assertEquals(
                got.map((row) => row.id),
                [earlyId, laterId],
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'getDocumentHistory delegates to Tx.getDocumentHistory',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (body) => body as Omit<
                    MessagePairEntity, 'id'
                >,
            );
            const kept = idByte(1);
            await store.append(
                kept,
                await ledgerFields({
                    id: kept,
                    path: IDEA,
                    name: DOC,
                    requester_identity_id: 'fa_owner',
                    method: 'PUT',
                    response_at: EARLY,
                    request: '',
                    response: '',
                    operation_id: idByte(9),
                }),
            );
            const other = idByte(3);
            await store.append(
                other,
                await ledgerFields({
                    id: other,
                    path: IDEA,
                    name: OTHER,
                    requester_identity_id: 'fa_owner',
                    method: 'PUT',
                    response_at: EARLY,
                    request: '',
                    response: '',
                    operation_id: idByte(9),
                }),
            );
            const got = await store.getDocumentHistory(
                IDEA, DOC,
            );
            assertEquals(
                got.map((row) => row.id), [kept],
            );
        } finally {
            await backend.close();
        }
    },
);
