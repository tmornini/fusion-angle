import {
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { MissingTableError } from '../api/db.ts';
import { ledgerFields } from './ledger-row.ts';
import { SuccessionConflict } from
    '../api/ledger-statement.ts';
import { rootBind } from '../api/ledger-root.ts';
import {
    encodeIdentifier,
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import type { StatementBind } from
    '../shared/ledger-statement.ts';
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
    'ensureTable creates the nil root',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 1);
            assertStrictEquals(
                rows[0]!.id, NIL_IDENTIFIER,
            );
        } finally {
            await backend.close();
        }
    },
);

// The root is the nil row at its address, as boot's gate
// reads it; another row there is not the root.
Deno.test(
    'ensureTable lands the nil root beside a row'
        + ' at its address',
    async () => {
        const backend = new SqliteBackend();
        try {
            const impostor = await pair({
                id: generateIdentifier(),
                path: '/migrations/',
                name: '0000-root',
            });
            await backend.seedTransaction(
                (tx) => tx.append(impostor),
            );
            await backend.ensureTable();
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(
                rows.some((row) =>
                    row.id === NIL_IDENTIFIER),
                true,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'ensureTable leaves an existing table intact',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const kept = await pair({ id: idByte(1) });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(kept),
            );
            await backend.ensureTable();
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 2);
            assertStrictEquals(
                rows.some((row) => row.id === kept.id),
                true,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'transaction before ensureTable throws',
    async () => {
        const backend = new SqliteBackend();
        try {
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.getAll(),
                ),
                MissingTableError,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a single put in a tx persists and reads back',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
                name: 'seven',
            });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(written),
            );
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getById<MessagePairEntity>(
                    written.id,
                ),
            );
            assertStrictEquals(got!.name, 'seven');
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'get returns null for an absent row',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getById<MessagePairEntity>(
                    idByte(4),
                ),
            );
            assertStrictEquals(got, null);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a NULL field rejects the put and rolls back',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
            });
            await assertRejects(
                () => backend.transaction(
                    'readwrite',
                    (tx) => tx.append({
                        ...written,
                        name: null,
                    } as { id: string }),
                ),
                Error,
                'NOT NULL',
            );
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 1);
            assertStrictEquals(
                rows[0]!.id, NIL_IDENTIFIER,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a readonly tx rejects a put',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
            });
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.append(written),
                ),
                Error,
                'readonly',
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'concurrent transactions on one table both persist',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const first = await pair({
                id: idByte(1),
                name: 'one',
            });
            const second = await pair({
                id: idByte(2),
                name: 'two',
            });
            const append = () => backend.transaction(
                'readwrite',
                async (tx) => {
                    const rows = await tx.getAll<{
                        id: string,
                    }>();
                    await tx.append(
                        rows.length === 1
                            ? first
                            : second,
                    );
                },
            );
            await Promise.all([append(), append()]);
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 3);
        } finally {
            await backend.close();
        }
    },
);

// A blind first version of one document; each call is a
// row of its own.
function firstVersionBind(): StatementBind {
    return {
        ...rootBind(generateIdentifier()),
        id: generateIdentifier(),
        path: '/succession/',
        name: 'document',
    };
}

// Both statements read the document's heads, find none,
// and await their hashes before either lands. The second
// to land must still see the first's claim, so the claims
// are read after the hashes, not with the heads.
Deno.test(
    'two first versions of one document in a tx:'
        + ' one conflicts',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const settled = await backend.transaction(
                'readwrite',
                (tx) => Promise.allSettled([
                    backend.executeLedger(
                        'blind',
                        [firstVersionBind()],
                        undefined,
                        tx,
                    ),
                    backend.executeLedger(
                        'blind',
                        [firstVersionBind()],
                        undefined,
                        tx,
                    ),
                ]),
            );
            assertStrictEquals(
                settled.filter((result) =>
                    result.status === 'fulfilled',
                ).length,
                1,
            );
            assertStrictEquals(
                settled.filter((result) =>
                    result.status === 'rejected'
                    && result.reason
                        instanceof SuccessionConflict,
                ).length,
                1,
            );
        } finally {
            await backend.close();
        }
    },
);
