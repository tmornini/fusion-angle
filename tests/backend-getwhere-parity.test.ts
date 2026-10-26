import {
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
import { encodeIdentifier } from
    '../shared/identifier.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';

// `getCollectionPairs` is the keyed-read seam. On the
// sqlite tier it must be byte-identical to
// `getAll(table).filter` on path — same matches, same
// order.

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

const ID_A = idByte(1);
const ID_B = idByte(2);
const ID_C = idByte(3);

const SAMPLE = await Promise.all([
    pair({
        id: ID_A,
        path: '/x/',
        response_at: '2026-01-01T00:00:00.000001Z',
    }),
    pair({
        id: ID_B,
        path: '/y/',
        response_at: '2026-01-01T00:00:00.000002Z',
    }),
    pair({
        id: ID_C,
        path: '/x/',
        response_at: '2026-01-01T00:00:00.000003Z',
        supersedes: ID_A,
    }),
]);

async function seed(
    backend: SqliteBackend,
    rows: MessagePairEntity[],
): Promise<void> {
    await backend.ensureTable();
    await backend.transaction(
        'readwrite',
        async (tx) => {
            for (const row of rows) {
                await tx.append(row);
            }
        },
    );
}

function byIndex(
    backend: SqliteBackend,
    key: string,
): Promise<MessagePairEntity[]> {
    return backend.transaction(
        'readonly',
        (tx) => tx.getCollectionPairs<
            MessagePairEntity
        >(key),
    );
}

function byScan(
    backend: SqliteBackend,
    key: string,
): Promise<MessagePairEntity[]> {
    return backend.transaction(
        'readonly',
        async (tx) => {
            const all = await tx.getAll<
                MessagePairEntity
            >();
            return all.filter(
                (row) => row.path === key,
            );
        },
    );
}

Deno.test(
    'sqlite: getCollectionPairs equals getAll filter'
        + ' for one',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/y/');
            assertEquals(
                got, await byScan(backend, '/y/'),
            );
            assertStrictEquals(got.length, 1);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs keeps order across N'
        + ' matches',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/x/');
            assertEquals(
                got, await byScan(backend, '/x/'),
            );
            assertEquals(
                got.map((row) => row.id),
                [ID_A, ID_C],
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs is empty for an'
        + ' absent key',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/z/');
            assertEquals(
                got, await byScan(backend, '/z/'),
            );
            assertEquals(got, []);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs is empty on an empty'
        + ' table',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, []);
            assertEquals(
                await byIndex(backend, '/x/'), [],
            );
        } finally {
            await backend.close();
        }
    },
);
