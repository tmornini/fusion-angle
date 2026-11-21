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

Deno.test(
    'a SQLite copy starts with the rows and diverges',
    async () => {
        const base = new SqliteBackend();
        try {
            await base.postSchemaCreation();
            const copy = base.copy();
            try {
                assert(copy.path !== base.path);
                assertStrictEquals(
                    await copy.hasSchema(), true,
                );
                await copy.deleteSchema();
                assertStrictEquals(
                    await copy.hasSchema(), false,
                );
                assertStrictEquals(
                    await base.hasSchema(), true,
                );
            } finally {
                await copy.close();
            }
        } finally {
            await base.close();
        }
    },
);

Deno.test('the SQLite probe is up, then down once closed',
async () => {
    const backend = new SqliteBackend();
    try {
        assertStrictEquals(await backend.probe(), 'up');
    } finally {
        await backend.close();
    }
    assertStrictEquals(await backend.probe(), 'down');
});
