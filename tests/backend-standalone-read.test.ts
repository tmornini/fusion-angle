import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { MissingTableError } from '../api/db.ts';
import { ledgerFields } from './ledger-row.ts';
import {
    encodeIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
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
        }),
    };
}

Deno.test(
    'read before ensureTable throws',
    async () => {
        const backend = new SqliteBackend();
        try {
            await assertRejects(
                () => backend.read(
                    (tx) => tx.getAll<MessagePairEntity>(),
                ),
                MissingTableError,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test('read rejects a put', async () => {
    const backend = new SqliteBackend();
    try {
        await backend.ensureTable();
        const written = await pair({ id: idByte(1) });
        await assertRejects(
            () => backend.read(
                (tx) => tx.append(written),
            ),
            Error,
            'readonly',
        );
    } finally {
        await backend.close();
    }
});

Deno.test(
    'standalone read during an open write sees'
        + ' committed rows, not the buffer',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const committed = await pair({
                id: idByte(1),
                name: 'committed',
            });
            const pending = await pair({
                id: idByte(2),
                name: 'pending',
            });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(committed),
            );
            const started = Promise.withResolvers<void>();
            const hold = Promise.withResolvers<void>();
            const write = backend.transaction(
                'readwrite',
                async (tx) => {
                    await tx.append(pending);
                    started.resolve();
                    await hold.promise;
                },
            );
            await started.promise;
            const seen = await backend.read(
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertEquals(
                seen.map((row) => row.id).sort(),
                [NIL_IDENTIFIER, committed.id].sort(),
            );
            hold.resolve();
            await write;
            const after = await backend.read(
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertEquals(
                after.map((row) => row.id).sort(),
                [
                    NIL_IDENTIFIER,
                    committed.id,
                    pending.id,
                ].sort(),
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'read handle does not notify',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            await backend.read(async (tx) => {
                assertStrictEquals(tx.notify, undefined);
            });
        } finally {
            await backend.close();
        }
    },
);
