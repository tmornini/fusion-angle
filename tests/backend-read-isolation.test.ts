import { assert, assertStrictEquals } from
    '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
import { encodeIdentifier } from
    '../shared/identifier.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';

// Reads hand out copies, never the buffered or committed
// row objects — the seam's value semantics: Postgres
// materializes a fresh row per read, and the test backend
// must not be weaker. A caller mutating a fetched row can
// never rewrite committed state.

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

const SEEDED = idByte(1);

async function seeded(
    backend: SqliteBackend,
): Promise<void> {
    const row = await pair({
        id: SEEDED,
        name: 'kept',
    });
    await backend.ensureTable();
    await backend.transaction(
        'readwrite',
        (tx) => tx.append(row),
    );
}

function readBack(
    backend: SqliteBackend,
): Promise<MessagePairEntity | null> {
    return backend.transaction(
        'readonly',
        (tx) => tx.getById<MessagePairEntity>(SEEDED),
    );
}

for (const name of ['sqlite']) {
    Deno.test(
        name + ': mutating a get() row does not'
            + ' reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const fetched = await readBack(backend);
                assert(fetched !== null);
                fetched.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': mutating a getAll() row does not'
            + ' reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const rows = await backend.transaction(
                    'readonly',
                    (tx) => tx.getAll<MessagePairEntity>(),
                );
                const fetched = rows.find(
                    (row) => row.id === SEEDED,
                );
                assert(fetched !== undefined);
                fetched.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': mutating a getCollectionPairs()'
            + ' row does not reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const rows = await backend.transaction(
                    'readonly',
                    (tx) => tx.getCollectionPairs<
                        MessagePairEntity
                    >('/x/'),
                );
                rows[0]!.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': in-tx mutation of a fetched row'
            + ' does not survive the transaction',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                await backend.transaction(
                    'readonly',
                    async (tx) => {
                        const row = await tx.getById<
                            MessagePairEntity
                        >(SEEDED);
                        row!.name = 'mutated';
                    },
                );
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );
}
