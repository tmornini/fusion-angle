import {
    assertEquals,
    assertRejects,
} from '@std/assert';
import { MemoryStorageBackend }
    from '../api/backend-memory.ts';
import { MissingTableError } from '../api/db.ts';
import { NIL_IDENTIFIER } from
    '../shared/identifier.ts';
import type { MessagePairEntity } from '../shared/types.ts';
import { placedPair } from './ledger-row.ts';

function pairAt(id: string): Promise<MessagePairEntity> {
    return placedPair({
        id,
        path: '/x/',
        name: id,
        response_at: '2026-01-01T00:00:00.000001Z',
    });
}

Deno.test(
    'read before ensureTable throws',
    async () => {
        const backend = new MemoryStorageBackend();
        await assertRejects(
            () => backend.read(
                tx => tx.getAll(),
            ),
            MissingTableError,
        );
    },
);

Deno.test(
    'read rejects a put',
    async () => {
        const backend = new MemoryStorageBackend();
        await backend.ensureTable();
        const row = await pairAt('a');
        await assertRejects(
            () => backend.read(
                tx => tx.append(row),
            ),
            Error,
            'readonly',
        );
    },
);

Deno.test(
    'standalone read during an open write sees'
        + ' committed rows, not the buffer',
    async () => {
        const backend = new MemoryStorageBackend();
        await backend.ensureTable();
        const committed = await pairAt('c');
        const buffered = await pairAt('u');
        await backend.transaction(
            'readwrite',
            tx => tx.append(committed),
        );
        const started = Promise.withResolvers<void>();
        const hold = Promise.withResolvers<void>();
        const write = backend.transaction(
            'readwrite',
            async (tx) => {
                await tx.append(buffered);
                started.resolve();
                await hold.promise;
            },
        );
        await started.promise;
        const seen = await backend.read(
            tx => tx.getAll(),
        );
        assertEquals(
            seen.map(r => r.id).sort(),
            [NIL_IDENTIFIER, 'c'],
        );
        hold.resolve();
        await write;
        const after = await backend.read(
            tx => tx.getAll(),
        );
        assertEquals(
            after.map(r => r.id).sort(),
            [NIL_IDENTIFIER, 'c', 'u'],
        );
    },
);
