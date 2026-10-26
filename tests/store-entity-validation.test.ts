import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { HistoryEntityStore } from
    '../api/store-history-entity.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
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

async function fields(): Promise<
    Omit<MessagePairEntity, 'id'>
> {
    const id = idByte(1);
    return ledgerFields({
        id,
        path: '/x/',
        name: 'kept',
        requester_identity_id: 'fa_owner',
        method: 'PUT',
        response_at: '2026-01-01T00:00:00.000000Z',
        request: '',
        response: '',
        operation_id: idByte(9),
    });
}

Deno.test(
    'HistoryEntityStore.append invokes the validator',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const body = await fields();
            let seen: Record<string, unknown> | null =
                null;
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (received) => {
                    seen = received;
                    return received as Omit<
                        MessagePairEntity, 'id'
                    >;
                },
            );
            await store.append(idByte(1), body);
            assertEquals(seen, body);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'HistoryEntityStore.append rethrows validator errors',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                () => {
                    throw new Error('nope');
                },
            );
            await assertRejects(
                async () => {
                    await store.append(
                        idByte(1), await fields(),
                    );
                },
                Error,
                'nope',
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'HistoryEntityStore.append writes the validator output',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (received) => ({
                    ...received,
                    name: 'changed',
                } as Omit<MessagePairEntity, 'id'>),
            );
            assertStrictEquals(
                await store.append(
                    idByte(1), await fields(),
                ),
                true,
            );
            const fetched = await store.getById(
                idByte(1),
            );
            assertStrictEquals(fetched.name, 'changed');
        } finally {
            await backend.close();
        }
    },
);
