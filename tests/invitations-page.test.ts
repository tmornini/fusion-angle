import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import type { RequestContext } from '../client/request-context.ts';
import { createAppClient } from '../web-app/app/client.ts';
import { readInviteeRows } from '../web-app/invitations/index.ts';
import type { InviteeRow } from
    '../web-app/app/presenters/invitation-list.ts';
import {
    HTTP_INTERNAL_ERROR,
    HTTP_NOT_FOUND,
    HTTP_OK,
    RequestError,
} from '../shared/http-errors.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { withinDeadline } from './fixtures/notification-stream.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { apiRequest } from './http-fixtures.ts';
import { IN_PROCESS_ORIGIN, inProcessFetch } from './in-page-facade.ts';
import { landMemberPii } from './membership-fixtures.ts';
import {
    seedOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import { organizationToken, reachableToken } from './token-fixtures.ts';

const AT = '2020-01-01T00:00:00.000000Z';
const OPEN = '2099-01-01T00:00:00.000000Z';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const TONY_IDENTITY_NAME = 'Tony Stark';
const TONY_MEMBER_NAME = 'Tony E. Stark';
const DAVE = generateIdentifier();
const DAVE_EMAIL = 'dave@x.com';
const NAME_READ = /\/(organization|inviter)$/;
// Both names for both rows: what a fan-out holds in flight
// at once, and a waterfall never does.
const NAME_READS = 4;
const FAN_OUT_DEADLINE_MS = 2000;

async function invite(
    db: MemoryDbAdapter,
    organization: string,
): Promise<string> {
    const res = await mailHandler(alwaysSent).handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + organization + '/invitations/',
        token: await organizationToken(TONY, organization),
        body: { email: DAVE_EMAIL, at: AT, expiresAt: OPEN },
    }));
    assertStrictEquals(res.status, 201);
    const body = await res.json() as { id: string };
    return body.id;
}

// Stark and Wayne, each seating TONY as its organization
// admin, his identity PII named TONY_IDENTITY_NAME and his
// member PII TONY_MEMBER_NAME, and each inviting the seatless
// DAVE; the ids are Stark's invitation, then Wayne's.
async function seedWorld(): Promise<{
    readonly db: MemoryDbAdapter;
    readonly ids: readonly [string, string];
}> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedOrganizationDocument(db, STARK, 'Stark Industries');
    await seedOrganizationDocument(db, WAYNE, 'Wayne Enterprises');
    await seedPersonIdentity(db, TONY, {
        name: TONY_IDENTITY_NAME,
        email: 'tony@stark.com',
        phone: '',
        bio: '',
    });
    await seedPersonIdentity(db, DAVE, {
        name: 'Dave',
        email: DAVE_EMAIL,
        phone: '',
        bio: '',
    });
    await seedSeat(db, STARK, TONY, 'admin', AT);
    await seedSeat(db, WAYNE, TONY, 'admin', AT);
    for (const organization of [STARK, WAYNE]) {
        await landMemberPii(db, organization, TONY, {
            name: TONY_MEMBER_NAME,
            email: 'tony@stark.com',
            phone: '',
            bio: '',
        });
    }
    return { db, ids: [await invite(db, STARK), await invite(db, WAYNE)] };
}

async function daveContext(fetcher: typeof fetch): Promise<RequestContext> {
    return createAppClient(createHttpFacade(
        IN_PROCESS_ORIGIN, fetcher, TEST_GIT_SHA,
    )).requestContext(await reachableToken(DAVE, []));
}

// A fetch that answers `status` and `body` to every path
// ending in `suffix` and hands the rest to the API. `settled`
// waits for every request it was handed, so none outlives a
// test that stops at the first refusal.
function answering(
    db: MemoryDbAdapter,
    suffix: string,
    status: number,
    body: unknown,
): {
    readonly fetch: typeof fetch;
    readonly settled: () => Promise<unknown>;
} {
    const inner = inProcessFetch(db);
    const handed: Promise<Response>[] = [];
    return {
        fetch: (input, init) => {
            const request = new Request(input, init);
            if (!new URL(request.url).pathname.endsWith(suffix)) {
                const answer = inner(request);
                handed.push(answer);
                return answer;
            }
            return Promise.resolve(Response.json(body, { status }));
        },
        settled: () => Promise.allSettled(handed),
    };
}

function namesByOrganization(
    rows: readonly InviteeRow[],
): Record<string, readonly (string | undefined)[]> {
    return Object.fromEntries(rows.map((row) => [
        row.organizationId,
        [row.organizationName, row.inviterName],
    ]));
}

function holds(
    rows: readonly InviteeRow[],
    key: 'organizationName' | 'inviterName',
): boolean[] {
    return rows.map((row) => Object.hasOwn(row, key));
}

Deno.test('every row\'s names are read at once after one list read',
async () => {
    const { db, ids } = await seedWorld();
    const inner = inProcessFetch(db);
    const sent: { readonly path: string; readonly search: string }[] = [];
    let release!: () => void;
    const opened = new Promise<void>((resolve) => { release = resolve; });
    let held = 0;
    const ctx = await daveContext(async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        sent.push({ path: url.pathname, search: url.search });
        if (NAME_READ.test(url.pathname)) {
            held += 1;
            if (held === NAME_READS) release();
            await opened;
        }
        return inner(request);
    });
    const reading = readInviteeRows(ctx);
    let rows: InviteeRow[];
    try {
        rows = await withinDeadline(
            reading, 'four name reads in flight together',
            FAN_OUT_DEADLINE_MS,
        );
    } finally {
        release();
        await Promise.allSettled([reading]);
    }
    const [list, ...names] = sent;
    assertStrictEquals(list?.path.endsWith('/invitations/'), true);
    assertStrictEquals(list?.search, '?state=pending');
    const nest = '/api/identities/' + DAVE + '/invitations/';
    assertEquals(
        new Set(names.map((name) => name.path)),
        new Set(ids.flatMap((id) => [
            nest + id + '/organization',
            nest + id + '/inviter',
        ])),
    );
    assertStrictEquals(names.length, NAME_READS);
    assertEquals(namesByOrganization(rows), {
        [STARK]: ['Stark Industries', TONY_MEMBER_NAME],
        [WAYNE]: ['Wayne Enterprises', TONY_MEMBER_NAME],
    });
});

Deno.test('a 404 or 410 leaves that row\'s name absent', async () => {
    const { db } = await seedWorld();
    for (const organization of [STARK, WAYNE]) {
        const removed = await handleRequest(db, apiRequest({
            method: 'DELETE',
            path: '/organizations/' + organization + '/invitations/'
                + membershipNameOf(organization, TONY) + '/pii',
            token: await organizationToken(TONY, organization),
        }));
        assertStrictEquals(removed.status, 204);
    }
    const gone = await readInviteeRows(await daveContext(inProcessFetch(db)));
    assertEquals(holds(gone, 'inviterName'), [false, false]);
    assertEquals(holds(gone, 'organizationName'), [true, true]);
    const missing = answering(
        db, '/organization', HTTP_NOT_FOUND,
        { error: 'stand-in ' + String(HTTP_NOT_FOUND) },
    );
    const absent = await readInviteeRows(await daveContext(missing.fetch));
    assertEquals(holds(absent, 'organizationName'), [false, false]);
});

Deno.test('a 500 from a name read surfaces', async () => {
    const { db } = await seedWorld();
    const failing = answering(
        db, '/inviter', HTTP_INTERNAL_ERROR,
        { error: 'stand-in ' + String(HTTP_INTERNAL_ERROR) },
    );
    const ctx = await daveContext(failing.fetch);
    const error = await assertRejects(
        () => readInviteeRows(ctx), RequestError,
    );
    await failing.settled();
    assertStrictEquals(error.status, HTTP_INTERNAL_ERROR);
});

// No stored state makes the read serve an empty name, so a
// stand-in answers one.
Deno.test('an empty name sets no key', async () => {
    const { db } = await seedWorld();
    const empty = answering(
        db, '/inviter', HTTP_OK, { id: TONY, name: '' },
    );
    const rows = await readInviteeRows(await daveContext(empty.fetch));
    await empty.settled();
    assertEquals(holds(rows, 'inviterName'), [false, false]);
    assertEquals(holds(rows, 'organizationName'), [true, true]);
});
