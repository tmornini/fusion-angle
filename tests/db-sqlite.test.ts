import {
    assert,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { sqliteDbAdapter } from
    '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';

Deno.test(
    'sqliteDbAdapter schema lifecycle',
    async () => {
        const adapter = sqliteDbAdapter();
        const backend =
            adapter.backend as SqliteBackend;
        let closed = false;
        try {
            assert(
                adapter.backend instanceof
                    SqliteBackend,
            );
            assertStrictEquals(
                await adapter.hasSchema(), false,
            );
            await adapter.postSchemaCreation();
            assertStrictEquals(
                await adapter.hasSchema(), true,
            );
            await adapter.deleteSchema();
            assertStrictEquals(
                await adapter.hasSchema(), false,
            );
            const file = backend.path;
            assertStrictEquals(
                Deno.statSync(file).isFile,
                true,
            );
            await backend.close();
            closed = true;
            assertThrows(
                () => Deno.statSync(file),
                Deno.errors.NotFound,
            );
            assertThrows(
                () => Deno.statSync(file + '-wal'),
                Deno.errors.NotFound,
            );
            assertThrows(
                () => Deno.statSync(file + '-shm'),
                Deno.errors.NotFound,
            );
        } finally {
            if (!closed) await backend.close();
        }
    },
);
