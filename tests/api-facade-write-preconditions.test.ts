import {
    assert,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import { stub } from '@std/testing/mock';
import { FakeTime } from '@std/testing/time';
import {
    sqliteDbAdapter,
    type SqliteDbAdapter,
} from '../api/db-sqlite.ts';
import { GET, PUT } from './in-page-facade.ts';
import { jitteredBackoff } from
    '../client/request-context.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    generateIdentifier,
    isIdentifier,
} from '../shared/identifier.ts';
import { operationIdHeader } from
    './operation-id-header.ts';


// Facade plumbing that carries the C6 retry loop's If-Match
// echo (client/flow-mutations.ts). Ideas/:id is
// simple-class (If-Match is inert there); the pin is that PUT
// hoists the header into the stored request message.

async function freshDb(): Promise<SqliteDbAdapter> {
    const db = sqliteDbAdapter();
    await seedAdminSchema(db);
    return db;
}

function ideaFields(title: string) {
    return {
        title,
        position: 1,
        problem_statement: 'p',
        target_users: 't',
        proposed_solution: 's',
        expected_outcome: 'o',
        success_metrics: 'm',
    };
}

function ideaPutBody(_ideaId: string, title: string) {
    return {
        ...ideaFields(title),
        state: 'active',
    };
}

Deno.test('PUT threads an arbitrary header field into the stored'
+ ' request message (a simple-class family never keys'
+ ' behavior off it — only the message carries it)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const ideaId = generateIdentifier();
    await PUT(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
            + ideaId,
        ideaPutBody(ideaId, 'Headers'), token,
        operationIdHeader([['x-probe', 'probe-value-123']]),
    );
    const stored = (await ownerPairsOf(db))
        .find(r => r.name === ideaId);
    assert(stored, 'a request row was stored');
    assert(
        stored!.request.includes('probe-value-123'),
        'the header value must reach the stored request'
        + ' message',
    );
});

Deno.test('PUT with only operation-id still returns'
+ ' the written body', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const ideaId = generateIdentifier();
    const written = (await PUT<{ id: string; title: string }>(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
            + ideaId,
        ideaPutBody(ideaId, 'No Headers'), token,
        operationIdHeader())).body().toValue();
    assertStrictEquals(written.title, 'No Headers');
});

Deno.test('a read answers its head\'s etag: the parsed body and'
+ ' the head pair id (streamed organizations/:id/ideas/:id)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const ideaId = generateIdentifier();
    await PUT(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
            + ideaId,
        ideaPutBody(ideaId, 'Plain'), token,
        operationIdHeader());
    const read = await GET<{
        id: string; title: string;
    }>(db, 'organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
        + ideaId, token, operationIdHeader());
    assertStrictEquals(read.body().toValue().title, 'Plain');
    const etag = read.query('header.etag').toText();
    assertMatch(etag, /^".*"$/);
    assert(isIdentifier(etag.slice(1, -1)));
});

Deno.test('jitteredBackoff waits base*2^(attempt-1) plus jitter'
+ ' (the C6 retry loop\'s pacing primitive)',
async () => {
    // BACKOFF_BASE_MS is 100; random fixed at 0 → delay
    // equals the base with no jitter added.
    using time = new FakeTime();
    using _randomStub = stub(Math, 'random', () => 0);

    let resolved = false;
    const p = jitteredBackoff(2).then(() => {
        resolved = true;
    });
    // attempt 2 → base = 100 * 2^(2-1) = 200
    time.tick(199);
    await Promise.resolve();
    assertStrictEquals(
        resolved, false,
        'must not resolve before the backoff delay',
    );
    time.tick(1);
    await p;
    assertStrictEquals(resolved, true);
});
