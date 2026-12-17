import {
    assert,
    assertMatch,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    postBootstrap,
    postMockDataLoad,
    type SeededCredentials,
} from '../api/mock-data.ts';
import { verifyPassword } from '../shared/password-hash.ts';
import { deriveCredentialsFor } from
    '../api/derive-identity-spine.ts';
import { credentialVerifierOf } from './identity-fixtures.ts';
import { seedAddress } from
    '../api/mock-data/seed-address.ts';

const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEED_PASSWORD_ALPHABET = /^[A-Za-z0-9_-]{22}$/;

function currentReveal(creds: SeededCredentials) {
    return creds.identities.find(
        c => c.identityId === 'XXZruirZyAOoRpNxaDnpSA');
}

function assertSeedPassword(password: string): void {
    assertStrictEquals(password.length, 22);
    assertMatch(password, SEED_PASSWORD_ALPHABET);
}

// Phase Final Task 2: identity_credentials ROW half stripped —
// admin credential oracle is the message plane.
async function adminVerifier(db: MemoryDbAdapter): Promise<string> {
    const rows = await deriveCredentialsFor(db, ADMIN);
    const cred = rows.find(r => r.kind === 'password');
    assert(cred, 'admin password credential seeded');
    const verifier = await credentialVerifierOf(db, ADMIN, cred.id);
    assert(verifier !== null, 'admin credential holds a verifier');
    return verifier;
}

Deno.test('bootstrap surfaces an admin password that verifies',
async () => {
    const db = memoryDbAdapter();
    const reveal = currentReveal(
        await postBootstrap(db));
    assert(reveal, 'current credential surfaced');
    assertStrictEquals(reveal.username, seedAddress('tony.stark'));
    assertSeedPassword(reveal.password);
    const verifier = await adminVerifier(db);
    // the line holds a hash, the suite's hasher's, never the
    // surfaced plaintext
    assertMatch(verifier, /^\$scrypt\$/);
    assertNotStrictEquals(verifier, reveal.password);
    // and the surfaced plaintext verifies against that hash
    assertStrictEquals(
        await verifyPassword(reveal.password, verifier),
        true);
    // Phase Final Stage B: identity spine tables retired.
});

Deno.test('mock data surfaces a verifying admin password',
async () => {
    const db = memoryDbAdapter();
    const reveal = currentReveal(
        await postMockDataLoad(db));
    assert(reveal, 'current credential surfaced');
    assertStrictEquals(
        await verifyPassword(
            reveal.password, await adminVerifier(db),
        ),
        true);
});

// Phase Final Task 1(d): SeededCredentials count is
// row-independent — 12 human passwords (buildMembers +
// buildUnaffiliatedIdentity) for mock-data; 1 for
// bootstrap.
Deno.test('mock-data surfaces exactly twelve human credentials',
async () => {
    const db = memoryDbAdapter();
    const creds = await postMockDataLoad(db);
    assertStrictEquals(creds.identities.length, 12);
    for (const cred of creds.identities) {
        assertSeedPassword(cred.password);
    }
});

Deno.test('bootstrap surfaces exactly one human credential',
async () => {
    const db = memoryDbAdapter();
    const creds = await postBootstrap(db);
    assertStrictEquals(creds.identities.length, 1);
    assertStrictEquals(
        creds.identities[0]!.identityId,
        'XXZruirZyAOoRpNxaDnpSA',
    );
    assertSeedPassword(creds.identities[0]!.password);
});

Deno.test('each seed run yields a distinct admin password',
async () => {
    const db1 = memoryDbAdapter();
    const db2 = memoryDbAdapter();
    const a = currentReveal(
        await postBootstrap(db1));
    const b = currentReveal(
        await postBootstrap(db2));
    assert(a && b, 'both surfaced');
    assertNotStrictEquals(a.password, b.password);
});
