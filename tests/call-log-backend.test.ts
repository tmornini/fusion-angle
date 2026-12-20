import { assertEquals, assertRejects } from '@std/assert';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { callLogBackend } from './fixtures/call-log-backend.ts';

Deno.test(
    'a call log names each scope\'s calls in the order they ran',
    async () => {
        const log = callLogBackend(new MemoryStorageBackend());
        const db = new BackedDbAdapter(log.backend, async () => {});
        await db.postSchemaCreation();
        const mark = log.calls().length;
        await db.messagePairs.getHeadPair('/invitations/', 'a:b');
        await log.backend.transaction('readwrite', async (tx) => {
            // The memory hold refuses an organization with no
            // document; the log keeps the call either way.
            await assertRejects(() => tx.holdOrganization('nowhere'));
            await tx.getHead('/invitations/', 'a:b');
        });
        assertEquals(
            log.calls().slice(mark).map(
                ({ scope, method, args }) => [scope, method, args],
            ),
            [
                ['read', 'begin', []],
                ['read', 'getHeadPair', ['/invitations/', 'a:b']],
                ['transaction', 'begin', ['readwrite']],
                ['transaction', 'holdOrganization', ['nowhere']],
                ['transaction', 'getHead', ['/invitations/', 'a:b']],
            ],
        );
    },
);

Deno.test(
    'a statement is logged under its transaction, and under no scope'
        + ' outside one',
    async () => {
        const log = callLogBackend(new MemoryStorageBackend());
        const db = new BackedDbAdapter(log.backend, async () => {});
        await db.postSchemaCreation();
        const mark = log.calls().length;
        let ordinal = -1;
        await log.backend.transaction('readwrite', async (tx) => {
            await log.backend.executeLedger('blind', [], undefined, tx);
            ordinal = log.calls().slice(mark).find(
                (call) => call.method === 'begin',
            )!.ordinal;
        });
        await log.backend.executeLedger(
            'blind', [], undefined, undefined,
        );
        const statements = log.calls().slice(mark).filter(
            (call) => call.method === 'executeLedger',
        );
        assertEquals(
            statements.map(({ scope, ordinal, args }) =>
                ({ scope, ordinal, args })),
            [
                { scope: 'transaction', ordinal, args: [[]] },
                { scope: 'none', ordinal: -1, args: [[]] },
            ],
        );
        assertEquals(ordinal >= 0, true);
    },
);
