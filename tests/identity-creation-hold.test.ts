import { assertRejects, assertStrictEquals } from '@std/assert';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import type { Tx } from '../api/db.ts';
import { generateIdentifier } from '../shared/identifier.ts';

// The memory twin of the identity-creation hold. Memory
// transactions are serial, so the twin has nothing to lock:
// it refuses a readonly transaction, as holdOrganization
// does, and resolves in a writable one.

async function ledger(): Promise<MemoryStorageBackend> {
    const backend = new MemoryStorageBackend();
    await backend.ensureTable();
    return backend;
}

Deno.test('the creation hold refuses a readonly transaction, as'
+ ' the organization hold does', async () => {
    const backend = await ledger();
    const refusalOf = (
        hold: (tx: Tx) => Promise<void>,
    ): Promise<Error> => assertRejects(
        () => backend.transaction('readonly', hold),
        Error,
        'readonly transaction',
    );
    const organization = await refusalOf(
        (tx) => tx.holdOrganization(generateIdentifier()),
    );
    const creation = await refusalOf(
        (tx) => tx.holdIdentityCreation(),
    );
    assertStrictEquals(creation.message, organization.message);
    await assertRejects(
        () => backend.read((tx) => tx.holdIdentityCreation()),
        Error,
        organization.message,
    );
});

Deno.test('the creation hold resolves in a writable transaction',
async () => {
    const backend = await ledger();
    assertStrictEquals(
        await backend.transaction(
            'readwrite', (tx) => tx.holdIdentityCreation(),
        ),
        undefined,
    );
});
