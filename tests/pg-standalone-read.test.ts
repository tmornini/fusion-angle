import { assert, assertEquals } from '@std/assert';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { BODY_INDEXED_PATH } from
    '../api/schema-postgres.ts';
import { ledgerFields } from './ledger-row.ts';
import {
    createFencedSchema,
    dropOwnerSchema,
    OWNER_URL,
} from './fixtures/postgres-logins.ts';

// Live pin: a standalone store read issues one SELECT
// with no BEGIN. Skip when FA_POSTGRES_OWNER_URL is unset so
// ./validate stays Postgres-free. Private schema per
// file; do not share schemas across files.

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_standalone_read';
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
        'postgres standalone read skipped without'
            + ' FA_POSTGRES_OWNER_URL',
        { ignore: true }, // FA_POSTGRES_OWNER_URL is unset
        () => {},
    );
} else {
    const schema = schemaName();
    const queries: string[] = [];
    const sql = connectPostgres(
        urlWithSearchPath(OWNER_URL, schema),
        {
            debug: (_connection, query) => {
                queries.push(query);
            },
        },
    );
    const backend = new PostgresBackend(sql);

    Deno.test.beforeAll(async () => {
        await createFencedSchema(sql, schema);
        await backend.ensureTable();
        await backend.transaction(
            'readwrite',
            async (tx) => {
                const id = 'aaaaaaaaaaaaaaaaaaaaaA';
                await tx.append({
                    id,
                    ...await ledgerFields({
                        id,
                        path: '/x/',
                        name: 'n',
                        requester_identity_id:
                            'WOTMsfERBVJEuTRTgrQptQ',
                        method: 'PUT',
                        response_at:
                            '2026-01-01T00:00:00.000000Z',
                        request:
                            'PUT /x/n HTTP/1.1\r\n\r\n',
                        response:
                            'HTTP/1.1 200 OK\r\n\r\n',
                        operation_id:
                            'WvNiHVgksjrlfhPfdgfcyQ',
                        supersedes: id,
                    }),
                });
            },
        );
    });

    Deno.test.afterAll(async () => {
        try {
            await dropOwnerSchema(sql, schema);
        } finally {
            await sql.end();
        }
    });

    Deno.test(
        'standalone read must not BEGIN',
        async () => {
            queries.length = 0;
            const adapter = new BackedDbAdapter(
                backend, async () => {},
            );
            await adapter.messagePairs.getCollectionPairs(
                '/x/',
            );
            assert(
                !queries.some(
                    q => /^\s*BEGIN\b/i.test(q),
                ),
                'standalone read must not BEGIN',
            );
            assert(
                queries.some(
                    q => /message_pairs/i.test(q),
                ),
                'standalone read must SELECT',
            );
        },
    );

    // One statement is one snapshot: a batch that looped
    // its single reads would answer the same rows here.
    Deno.test(
        'a head batch reads in one statement',
        async () => {
            queries.length = 0;
            const answers = await backend.read(
                (tx) => tx.getCollectionHeadPairsBatch([
                    { path: '/x/' },
                    { path: '/y/' },
                    {
                        path: BODY_INDEXED_PATH,
                        contains: { k: 'v' },
                    },
                ]),
            );
            assertEquals(
                answers.map((answer) => answer.length),
                [1, 0, 0],
            );
            assertEquals(queries.length, 1);
        },
    );
}
