import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    inPageContext,
    recordedContext,
} from './in-page-facade.ts';
import { devToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedIdentityCredential } from './identity-fixtures.ts';
import {
    postIdentityCredentialRevocation,
    getIdentityCredentialState,
} from
    '../client/identity-credentials.ts';
import { deriveCredentialsFor } from
    '../api/derive-identity-spine.ts';
import { RequestError } from '../shared/http-errors.ts';
import {
    resetClock,
    setClockForTest,
} from '../shared/types.ts';

const ORPHAN = 'pnXmXrxOWayANgDLdCjuBw';
const SELF = 'XXZruirZyAOoRpNxaDnpSA';

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

async function seedPassword(
    db: MemoryDbAdapter,
    cid: string,
    status: 'set' | 'revoked',
    at: string,
): Promise<void> {
    await seedIdentityCredential(db, SELF, cid, {
        identity_id: SELF, kind: 'password', status, at,
    });
}

async function setup() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return { db, ctx: inPageContext(db, await devToken()) };
}

// A revocation marks the credential revoked; the server
// mints every verifier, so the client sends none (spec
// decision 6).
Deno.test('a revocation sends no secret', async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const { ctx, sent } = recordedContext(db, await devToken());
    await postIdentityCredentialRevocation(ctx, SELF, 'password');
    const writes = sent.filter((request) =>
        request.method === 'PUT');
    assertStrictEquals(writes.length, 1);
    const body = JSON.parse(writes[0]!.body!) as
        Record<string, unknown>;
    assertEquals(
        Object.keys(body).sort(),
        ['at', 'identity_id', 'kind', 'status'],
    );
    assertStrictEquals(body['status'], 'revoked');
});

// Phase Final Task 2: identity_credentials ROW half stripped —
// event count and active state live on the message plane.

Deno.test('an admin cannot revoke a membership-less'
    + ' credential',
async () => {
    const { db, ctx } = await setup();
    await seedIdentityCredential(db, 'pnXmXrxOWayANgDLdCjuBw'
        , 'WeXjAaAxGSpLpamfEuvcww', {
        identity_id: 'pnXmXrxOWayANgDLdCjuBw',
        kind: 'password',
        status: 'set',
        at: '2026-01-01T00:00:00.000000Z',
    });
    await seedIdentityCredential(db, 'pnXmXrxOWayANgDLdCjuBw', 'c2', {
        identity_id: 'pnXmXrxOWayANgDLdCjuBw',
        kind: 'password',
        status: 'rotated',
        at: '2026-01-02T00:00:00.000000Z',
    });
    const before = (await db.messagePairs.getAll()).length;
    const err = await assertRejects(
        () => postIdentityCredentialRevocation(
            ctx, ORPHAN, 'password',
        ),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assert(err.message.startsWith(
        'forbidden: PUT /identities/' + ORPHAN
            + '/credentials/',
    ));
    assert(err.message.includes(
        'names an identity outside this organization',
    ));
    const events = await deriveCredentialsFor(db, ORPHAN);
    assertStrictEquals(events.length, 2);
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('an admin cannot read a membership-less'
    + ' credential ledger',
async () => {
    const { db, ctx } = await setup();
    await seedIdentityCredential(db, 'pnXmXrxOWayANgDLdCjuBw'
        , 'WeXjAaAxGSpLpamfEuvcww', {
        identity_id: 'pnXmXrxOWayANgDLdCjuBw',
        kind: 'password',
        status: 'set',
        at: '2026-01-01T00:00:00.000000Z',
    });
    const before = (await db.messagePairs.getAll()).length;
    const err = await assertRejects(
        () => getIdentityCredentialState(ctx, ORPHAN),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside(
            'GET',
            '/identities/' + ORPHAN + '/credentials/',
        ) + ' ()',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

// The state ranks credentials by the order they landed, never
// by the `at` their bodies name (design, Stage 0).
Deno.test('a set landed after a revocation dated 2999 is'
    + ' active',
async () => {
    const { db, ctx } = await setup();
    await seedPassword(db, 'WeXjAaAxGSpLpamfEuvcww', 'revoked',
        '2999-01-01T00:00:00.000000Z');
    await seedPassword(db, 'CrCrCrCrCrCrCrCrCrCrCQ', 'set',
        '2026-01-01T00:00:00.000000Z');
    assertEquals(
        await getIdentityCredentialState(ctx, SELF),
        { active: ['password'] },
    );
});

// Two writes in one millisecond, so in one Last-Modified
// second: only the six-digit stamp tells which landed last.
Deno.test('a set landed in the same second as a revocation'
    + ' is active',
async () => {
    const { db, ctx } = await setup();
    const instant = Date.now();
    setClockForTest(() => instant);
    try {
        await seedPassword(db, 'WeXjAaAxGSpLpamfEuvcww',
            'revoked', '2026-01-01T00:00:00.000000Z');
        await seedPassword(db, 'CrCrCrCrCrCrCrCrCrCrCQ',
            'set', '2026-01-01T00:00:00.000000Z');
    } finally {
        resetClock();
    }
    assertEquals(
        await getIdentityCredentialState(ctx, SELF),
        { active: ['password'] },
    );
});

Deno.test('an admin cannot read a membership-less'
    + ' credential by at',
async () => {
    const { db, ctx } = await setup();
    // Appended in REVERSE chronological order: the later
    // 'set' precedes the earlier 'revoked' in the array,
    // so array-order "last wins" would wrongly revoke.
    await seedIdentityCredential(db, 'pnXmXrxOWayANgDLdCjuBw'
        , 'WeXjAaAxGSpLpamfEuvcww', {
        identity_id: 'pnXmXrxOWayANgDLdCjuBw',
        kind: 'password',
        status: 'set',
        at: '2026-02-01T00:00:00.000000Z',
    });
    await seedIdentityCredential(db, 'pnXmXrxOWayANgDLdCjuBw', 'c2', {
        identity_id: 'pnXmXrxOWayANgDLdCjuBw',
        kind: 'password',
        status: 'revoked',
        at: '2026-01-01T00:00:00.000000Z',
    });
    const err = await assertRejects(
        () => getIdentityCredentialState(ctx, ORPHAN),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside(
            'GET',
            '/identities/' + ORPHAN + '/credentials/',
        ) + ' ()',
    );
    assertStrictEquals(
        (await deriveCredentialsFor(db, ORPHAN)).length, 2,
    );
});
