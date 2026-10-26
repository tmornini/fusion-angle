import {
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import type { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import {
    createFencedSchema,
    dropOwnerSchema,
    OWNER_URL,
} from './fixtures/postgres-logins.ts';

const PAIR_ID = 'syWUUcdBSbBgMwBiCrgbDw';

Deno.test(
    'postSchemaCreation/hasSchema/deleteSchema'
        + ' lifecycle',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            assertStrictEquals(
                await adapter.hasSchema(), false,
                'fresh storage has no schema',
            );
            await adapter.postSchemaCreation();
            assertStrictEquals(
                await adapter.hasSchema(), true,
                'postSchemaCreation makes hasSchema true',
            );
            await adapter.deleteSchema();
            assertStrictEquals(
                await adapter.hasSchema(), false,
                'deleteSchema returns to empty',
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);

Deno.test(
    'postSchemaCreation is idempotent on re-run',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            await adapter.postSchemaCreation();
            await adapter.messagePairs.append(
                PAIR_ID,
                await ledgerFields({
                    id: PAIR_ID,
                    path: '/organizations/'
                        + 'AjdvjuECVZEgZoFajaIEkg/ideas/',
                    name: '42',
                    requester_identity_id:
                        'XXZruirZyAOoRpNxaDnpSA',
                    method: 'PUT',
                    response_at:
                        '2026-01-01T00:00:00.000001Z',
                    request: 'PUT /organizations/'
                        + 'AjdvjuECVZEgZoFajaIEkg/ideas/42'
                        + ' HTTP/1.1\r\n\r\n',
                    response: 'HTTP/1.1 200 OK\r\n\r\n',
                    operation_id:
                        '0123456789ABCDEFGHIJKw',
                }),
            );
            await adapter.postSchemaCreation();
            const requests =
                await adapter.messagePairs.getAll();
            assertStrictEquals(
                requests.length, 2,
                'second postSchemaCreation preserves'
                    + ' data',
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);

Deno.test(
    'DbAdapter has no snapshot dump or restore',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            assertStrictEquals(
                'getSnapshot' in adapter, false,
            );
            assertStrictEquals(
                'putSnapshot' in adapter, false,
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_lifecycle';
    if (!IDENT.test(name)) {
        throw new Error('invalid FA_SCHEMA_NAME');
    }
    return name;
}

function urlWithSearchPath(
    url: string,
    schema: string,
): string {
    const parsed = new URL(url);
    parsed.searchParams.set('search_path', schema);
    return parsed.href;
}

if (OWNER_URL === undefined || OWNER_URL === '') {
    Deno.test(
        'postgres column types skipped without'
        + ' FA_POSTGRES_OWNER_URL',
        { ignore: true }, // FA_POSTGRES_OWNER_URL is unset
        () => {},
    );
} else {
    const schema = schemaName();
    const sql = connectPostgres(
        urlWithSearchPath(OWNER_URL, schema),
    );
    const backend = new PostgresBackend(sql);

    Deno.test.beforeAll(async () => {
        await createFencedSchema(sql, schema);
        await backend.ensureTable();
    });

    Deno.test.afterAll(async () => {
        try {
            await dropOwnerSchema(sql, schema);
        } finally {
            await sql.end();
        }
    });

    Deno.test(
        'fa_message_pairs.id and operation_id are uuid',
        async () => {
            const rows = await sql.query<{
                column_name: string;
                data_type: string;
            }>`
                SELECT column_name, data_type
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'fa_message_pairs'
                  AND column_name IN (
                      'id', 'operation_id',
                      'name',
                      'requester_identity_id'
                  )
            `;
            const typeOf = new Map(
                rows.map((row) => [
                    row.column_name, row.data_type,
                ]),
            );
            assertStrictEquals(typeOf.get('id'), 'uuid');
            assertStrictEquals(
                typeOf.get('operation_id'), 'uuid',
            );
            assertStrictEquals(typeOf.get('name'), 'text');
            assertStrictEquals(
                typeOf.get('requester_identity_id'),
                'text',
            );
        },
    );

    Deno.test(
        'response_at is timestamptz and request_at is gone',
        async () => {
            const columns = await sql.query<{
                column_name: string;
                data_type: string;
            }>`
                SELECT column_name, data_type
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'fa_message_pairs'
                  AND column_name IN (
                      'request_at', 'response_at'
                  )
                ORDER BY column_name
            `;
            assertEquals(
                columns.map((row) => row.column_name),
                ['response_at'],
            );
            assertEquals(
                columns.map((row) => row.data_type),
                ['timestamp with time zone'],
            );
            const checks = await sql.query<{
                conname: string;
            }>`
                SELECT conname FROM pg_constraint
                WHERE conrelid =
                    'fa_message_pairs'::regclass
                  AND conname LIKE '%_at_chk'
            `;
            // .length, not a bare array compare: npm:postgres
            // returns its own Result (an Array subclass), and
            // std/assert's equal() treats that as unequal to
            // a plain [] even when both are empty.
            assertEquals(checks.length, 0);
        },
    );
}
