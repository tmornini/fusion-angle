import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import { FakeTime } from '@std/testing/time';
import { handleRequest } from '../api/api.ts';
import {
    basicAuthorization,
    identityDefaultOrganization,
} from '../api/authentication.ts';
import type { MemoryStorageBackend } from
    '../api/backend-memory.ts';
import type { ServedDbAdapter } from '../api/db-backed.ts';
import { servedMemoryDbAdapterOver } from '../api/db-memory.ts';
import {
    buildMembers,
    buildUnaffiliatedIdentity,
} from '../api/mock-data/members.ts';
import {
    assignOrganization,
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../api/mock-data/seed-constants.ts';
import { WO01_ID } from '../api/mock-data/seed-message-pairs.ts';
import {
    notificationStreamEndOf,
    type StreamEndReason,
} from '../api/notification-hub.ts';
import { offeredVerbs, routePatternOf } from
    '../api/route-surface.ts';
import { routes } from '../api/routes.ts';
import { ACCESS_TTL_SECONDS } from
    '../api/token-lifetimes.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    HEARTBEAT_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import {
    type Id,
    type IdentityPiiEntity,
    type MemberPiiBody,
    MS_PER_SECOND,
    nowUtc,
    resetClock,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import {
    nextFrame,
    readerPastOpen,
    streamToken,
    TEST_NOTIFICATION_LIMITS,
} from './fixtures/notification-stream.ts';
import {
    apiRequest,
    framedRequest,
    invitationLatched,
    presentedFields,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import { seedIdentityCredential } from './identity-fixtures.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { seededMockDb, testHashPassword } from './mock-seed.ts';
import { organizationToken } from './token-fixtures.ts';

// GET identities/:id/notifications, through the gate: the
// stream hears its token's identity and the one organization
// the fence resolved for that token, and no more. Each test
// that sends a request sends it to its own served copy of
// the seed. A stream a test opens is read from its open
// frame, and is cancelled or read to its end. A test that
// reads past the open frame runs under fake time and asks
// for the frame at the next beat, so a ring that never came
// is a failed assertion and never a stalled test.

const BASE = 'http://localhost';
const STREAM_ROUTE = 'identities/:id/notifications';
const STARK = STARK_ORGANIZATION;
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const ADMIN_EMAIL = buildMembers().find(
    (member) => member.id === ADMIN,
)!.email;
const INVITEE = buildUnaffiliatedIdentity().id;
const INVITEE_EMAIL = buildUnaffiliatedIdentity().email;

// The seed's members of one organization and no other.
function membersOf(organization: Id): readonly Id[] {
    return buildMembers()
        .filter((member, index) => member.id !== ADMIN
            && assignOrganization(index) === organization)
        .map((member) => member.id);
}

const MEMBER = membersOf(STARK)[0]!;
const BYSTANDER = membersOf(STARK)[1]!;
const WAYNE_MEMBER = membersOf(ORGANIZATION_TWO)[0]!;
// A writer in each organization who is not ADMIN: its write
// names ADMIN's stream by its organization or not at all.
const WRITER_IN: Readonly<Record<Id, Id>> = {
    [STARK]: MEMBER,
    [ORGANIZATION_TWO]: WAYNE_MEMBER,
};

// When the chat message the ring test sends was written.
const CHAT_AT = '2026-01-01T00:00:00.000000Z';

const PASSWORD = 'hunter2-s3cret';
const PKCE_VERIFIER = 'pkce-verifier-api-notifications';
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const HEARTBEAT_MS =
    TEST_NOTIFICATION_LIMITS.heartbeatSeconds * MS_PER_SECOND;
// How far into its token's lifetime the late stream opens,
// and what that leaves it.
const LATE_OPEN_SECONDS = 5 * 60;
const LEFT_AT_OPEN_SECONDS = ACCESS_TTL_SECONDS - LATE_OPEN_SECONDS;

// The seed is landed here, on the wall clock: under a held
// clock its thousands of stamps would never leave one
// millisecond.
async function servedWorld(): Promise<ServedDbAdapter> {
    const seeded = await seededMockDb();
    return servedMemoryDbAdapterOver(
        seeded.backend as MemoryStorageBackend,
        TEST_NOTIFICATION_LIMITS,
    );
}

// Fake time for one body, so a tick reaches the heartbeat
// and a token is minted on the clock the hub judges it by.
// Fake time holds every timer armed under it, where the
// sanitizers cannot look: the body leaves none. A request
// past a tick leaves the product clock's last stamp ahead
// of the wall clock, so that stamp is cleared as the body
// ends.
async function underFakeTime(
    body: (time: FakeTime) => Promise<void>,
): Promise<void> {
    using time = new FakeTime();
    try {
        await body(time);
        assertStrictEquals(time.next(), false);
    } finally {
        resetClock();
    }
}

function streamRequest(identity: Id, token: string): Request {
    return apiRequest({
        method: 'GET',
        path: '/identities/' + identity + '/notifications',
        token,
    });
}

async function openedStream(
    db: ServedDbAdapter,
    identity: Id,
    token: string,
): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    return readerPastOpen(
        await handleRequest(db, streamRequest(identity, token)),
    );
}

// The stream's frame at its next beat. A ring that waits is
// read ahead of the beat, which writes nothing behind it;
// where no ring waits, the beat is what is read.
function frameAtBeat(
    time: FakeTime,
    reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string> {
    time.tick(HEARTBEAT_MS);
    return nextFrame(reader);
}

// Why the stream `response` carries ended, or 'open' while
// it has not: an ending already settled wins the race.
async function endOf(
    response: Response,
): Promise<StreamEndReason | 'open'> {
    const ended = notificationStreamEndOf(response);
    assert(ended !== undefined);
    const end = await Promise.race([
        ended, Promise.resolve(undefined),
    ]);
    return end === undefined ? 'open' : end.reason;
}

async function answered(
    response: Response,
    status: number,
): Promise<void> {
    const text = await response.text();
    assertStrictEquals(response.status, status, text);
}

// A new idea in `organization`, written under `token`.
async function putIdea(
    db: ServedDbAdapter,
    organization: Id,
    token: string,
): Promise<void> {
    await answered(await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + organization + '/ideas/'
            + generateIdentifier(),
        token,
        body: {
            title: 'Rung',
            position: 1,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'active',
        },
    })), 201);
}

// The seed holds the invitee's pending Stark invitation.
async function revokeInvitation(
    db: ServedDbAdapter,
    token: string,
): Promise<void> {
    await answered(await handleRequest(
        db,
        await invitationLatched(db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + STARK + '/invitations/'
                + STARK + ':' + INVITEE,
            token,
            body: { state: 'revoked', at: nowUtc() },
        })),
    ), 200);
}

function tokenRequest(
    headers: Readonly<Record<string, string>>,
    body: Readonly<Record<string, string>>,
): Request {
    return framedRequest(BASE + '/authentication/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
    });
}

// The fields of an authentication route's 200.
async function granted(
    response: Response,
): Promise<Record<string, unknown>> {
    const fields = await presentedFields(response);
    assertStrictEquals(
        response.status, 200, JSON.stringify(fields),
    );
    return fields;
}

// The password sign-in as ADMIN, through the product's own
// formers: the authorize, then the mint that spends its
// code. It hands back the refresh token its cookie carries.
async function signIn(db: ServedDbAdapter): Promise<string> {
    const authorized = await granted(await handleRequest(
        db,
        framedRequest(BASE + '/authentication/authorize', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(
                    ADMIN_EMAIL, PASSWORD,
                ),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: bytesToBase64Url(
                    await sha256Bytes(PKCE_VERIFIER),
                ),
                code_challenge_method: 'S256',
            }),
        }),
    ));
    const minted = await handleRequest(db, tokenRequest(
        {
            authorization: basicAuthorization(
                String(authorized.code), PKCE_VERIFIER,
            ),
        },
        { grant_type: 'authorization_code', client_id: 'web' },
    ));
    const refresh = refreshTokenFromSetCookie(minted);
    await granted(minted);
    return refresh;
}

Deno.test("a write rings a co-member's open stream", async () => {
    const db = await servedWorld();
    await underFakeTime(async (time) => {
        const response = await handleRequest(db, streamRequest(
            MEMBER, await streamToken(MEMBER, STARK),
        ));
        assertStrictEquals(response.status, 200);
        assertStrictEquals(
            response.headers.get('content-type'),
            'text/event-stream',
        );
        assertStrictEquals(
            response.headers.get('cache-control'),
            'no-store, no-transform',
        );
        // The gate hands back the hub's own response: the
        // listener that logs a stream's end finds it by
        // this object.
        assert(notificationStreamEndOf(response) !== undefined);
        const reader = await readerPastOpen(response);
        await putIdea(
            db, STARK, await organizationToken(ADMIN, STARK),
        );
        assertStrictEquals(
            await frameAtBeat(time, reader), RING_FRAME,
        );
        await reader.cancel();
    });
});

Deno.test('an invitation rings the invitee, who has no seat',
async () => {
    const db = await servedWorld();
    const admin = await organizationToken(ADMIN, STARK);
    // A repeat of the seeded invitation lands nothing, so
    // it is revoked before the stream opens: the invitation
    // then lands a row, and its ring is the stream's first.
    await revokeInvitation(db, admin);
    // An invitation mails its invitee: the door holds a sender.
    const door = mailHandler(alwaysSent);
    await underFakeTime(async (time) => {
        const reader = await openedStream(
            db, INVITEE, await streamToken(INVITEE, undefined, []),
        );
        const at = nowUtc();
        await answered(await door.handle(db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/invitations/',
            token: admin,
            body: {
                email: INVITEE_EMAIL,
                at,
                expiresAt: addUtcSeconds(at, WEEK_SECONDS),
            },
        })), 201);
        assertStrictEquals(
            await frameAtBeat(time, reader), RING_FRAME,
        );
        await reader.cancel();
    });
});

Deno.test(
    'an organization admin edit of a member rings that'
    + ' organization',
    async () => {
        const db = await servedWorld();
        const token = await organizationToken(ADMIN, STARK);
        const path = '/organizations/' + STARK + '/invitations/'
            + membershipNameOf(STARK, MEMBER) + '/pii';
        const read = await handleRequest(db, apiRequest({
            method: 'GET', path, token,
        }));
        const tag = read.headers.get('etag');
        const held: MemberPiiBody = await read.json();
        assertStrictEquals(read.status, 200, JSON.stringify(held));
        assert(tag !== null);
        await underFakeTime(async (time) => {
            // Neither the member edited nor the
            // organization admin who edits: the
            // organization alone names this stream.
            const reader = await openedStream(
                db, BYSTANDER,
                await streamToken(BYSTANDER, STARK),
            );
            await answered(await handleRequest(db, apiRequest({
                method: 'PUT', path, token,
                body: {
                    name: 'Ada',
                    email: held.email,
                    phone: held.phone,
                    bio: held.bio,
                },
                headers: { 'If-Match': tag },
            })), 200);
            assertStrictEquals(
                await frameAtBeat(time, reader), RING_FRAME,
            );
            await reader.cancel();
        });
    },
);

// ADMIN sits at Stark and at Wayne, and writes their own
// identity PII under a Stark token.
Deno.test(
    'a person\'s own identity PII write rings the organization'
    + ' their token names and them, and no other organization',
    async () => {
        const db = await servedWorld();
        const token = await organizationToken(ADMIN, STARK);
        const path = '/identities/' + ADMIN + '/pii';
        const read = await handleRequest(db, apiRequest({
            method: 'GET', path, token,
        }));
        const tag = read.headers.get('etag');
        const held: IdentityPiiEntity = await read.json();
        assertStrictEquals(read.status, 200, JSON.stringify(held));
        assert(tag !== null);
        await underFakeTime(async (time) => {
            const stark = await openedStream(
                db, BYSTANDER, await streamToken(BYSTANDER, STARK),
            );
            const wayne = await openedStream(
                db, WAYNE_MEMBER,
                await streamToken(WAYNE_MEMBER, ORGANIZATION_TWO),
            );
            // The writer's own stream under its Wayne token,
            // which the write's organization does not name.
            const own = await openedStream(
                db, ADMIN, await streamToken(ADMIN, ORGANIZATION_TWO),
            );
            await answered(await handleRequest(db, apiRequest({
                method: 'PUT', path, token,
                body: {
                    name: 'Rung',
                    email: held.email,
                    phone: held.phone,
                    bio: held.bio,
                },
                headers: { 'If-Match': tag },
            })), 200);
            assertStrictEquals(
                await frameAtBeat(time, stark), RING_FRAME,
            );
            assertStrictEquals(
                await frameAtBeat(time, own), RING_FRAME,
            );
            assertStrictEquals(
                await frameAtBeat(time, wayne), HEARTBEAT_FRAME,
            );
            await stark.cancel();
            await own.cancel();
            await wayne.cancel();
        });
    },
);

Deno.test('a sign-in, a refresh, and an exchange ring no stream',
async () => {
    const db = await servedWorld();
    await seedIdentityCredential(
        db, ADMIN, generateIdentifier(),
        {
            identity_id: ADMIN,
            kind: 'password',
            status: 'set',
            at: nowUtc(),
        },
        await testHashPassword(PASSWORD),
    );
    await underFakeTime(async (time) => {
        // The identity the sign-in, the refresh, and the
        // exchange below are made for, in the organization
        // the exchange names: one that rang by its claims
        // would ring this stream.
        const reader = await openedStream(
            db, ADMIN, await streamToken(ADMIN, STARK),
        );
        const refresh = await signIn(db);
        const refreshed = await granted(await handleRequest(
            db,
            tokenRequest(
                { cookie: 'refresh_token=' + refresh },
                { grant_type: 'refresh' },
            ),
        ));
        await granted(await handleRequest(db, tokenRequest(
            {
                authorization: 'Bearer '
                    + String(refreshed.access_token),
            },
            { grant_type: 'token-exchange', organization: STARK },
        )));
        assertStrictEquals(
            await frameAtBeat(time, reader), HEARTBEAT_FRAME,
        );
        await reader.cancel();
    });
});

Deno.test("a foreign organization's write rings nothing",
async () => {
    const db = await servedWorld();
    await underFakeTime(async (time) => {
        const reader = await openedStream(
            db, MEMBER, await streamToken(MEMBER, STARK),
        );
        await putIdea(
            db, ORGANIZATION_TWO,
            await organizationToken(WAYNE_MEMBER, ORGANIZATION_TWO),
        );
        assertStrictEquals(
            await frameAtBeat(time, reader), HEARTBEAT_FRAME,
        );
        await reader.cancel();
    });
});

// A chat send rings as every wired write does: its fenced
// organization, so a co-member hears it and Wayne does not.
Deno.test('a chat send rings its organization', async () => {
    const db = await servedWorld();
    await underFakeTime(async (time) => {
        const stark = await openedStream(
            db, MEMBER, await streamToken(MEMBER, STARK),
        );
        const wayne = await openedStream(
            db, WAYNE_MEMBER,
            await streamToken(WAYNE_MEMBER, ORGANIZATION_TWO),
        );
        await answered(await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + STARK + '/work-orders/'
                + WO01_ID + '/chat/' + generateIdentifier(),
            token: await organizationToken(BYSTANDER, STARK),
            body: { text: 'Rung', sent_at: CHAT_AT, at: CHAT_AT },
            headers: { 'If-None-Match': '*' },
        })), 201);
        assertStrictEquals(
            await frameAtBeat(time, stark), RING_FRAME,
        );
        assertStrictEquals(
            await frameAtBeat(time, wayne), HEARTBEAT_FRAME,
        );
        await stark.cancel();
        await wayne.cancel();
    });
});

Deno.test('a flat token hears its default organization alone',
async () => {
    const db = await servedWorld();
    // ADMIN sits in both organizations, and its flat token
    // lists both, the other one first: the fence resolves
    // the one that is its default.
    const fenced = await identityDefaultOrganization(db, ADMIN);
    assert(fenced === STARK || fenced === ORGANIZATION_TWO);
    const unfenced = fenced === STARK ? ORGANIZATION_TWO : STARK;
    await underFakeTime(async (time) => {
        const reader = await openedStream(
            db, ADMIN,
            await streamToken(
                ADMIN, undefined, [unfenced, fenced],
            ),
        );
        // Each write is another identity's, so only its
        // organization could name this stream.
        await putIdea(
            db, unfenced,
            await organizationToken(WRITER_IN[unfenced]!, unfenced),
        );
        assertStrictEquals(
            await frameAtBeat(time, reader), HEARTBEAT_FRAME,
        );
        await putIdea(
            db, fenced,
            await organizationToken(WRITER_IN[fenced]!, fenced),
        );
        assertStrictEquals(
            await frameAtBeat(time, reader), RING_FRAME,
        );
        await reader.cancel();
    });
});

Deno.test(
    'an identity with no organization hears its identity alone',
    async () => {
        const db = await servedWorld();
        const admin = await organizationToken(ADMIN, STARK);
        await underFakeTime(async (time) => {
            // Its token claims Stark and lists no
            // organization, so the fence resolves none for
            // it: the claim names nothing the stream hears.
            const reader = await openedStream(
                db, INVITEE, await streamToken(INVITEE, STARK, []),
            );
            await putIdea(db, STARK, admin);
            assertStrictEquals(
                await frameAtBeat(time, reader), HEARTBEAT_FRAME,
            );
            // The invitation is the invitee's own, so its
            // revocation names the identity.
            await revokeInvitation(db, admin);
            assertStrictEquals(
                await frameAtBeat(time, reader), RING_FRAME,
            );
            await reader.cancel();
        });
    },
);

// The bound the gate hands the hub is the verified token's
// own `exp`: a stream opened five minutes into its token's
// fifteen ends ten minutes on, not one access lifetime on.
Deno.test("a stream opened late ends at its token's exp",
async () => {
    const db = await servedWorld();
    await underFakeTime(async (time) => {
        const token = await streamToken(MEMBER, STARK);
        time.tick(LATE_OPEN_SECONDS * MS_PER_SECOND);
        const response = await handleRequest(
            db, streamRequest(MEMBER, token),
        );
        const reader = await readerPastOpen(response);
        // `exp` is a whole second, and the mint was some
        // way into one: a second short of what was left,
        // the token still lives.
        time.tick((LEFT_AT_OPEN_SECONDS - 1) * MS_PER_SECOND);
        assertStrictEquals(await endOf(response), 'open');
        time.tick(MS_PER_SECOND);
        assertStrictEquals(await endOf(response), 'expired');
        // The first beat was written, and the stream
        // closed behind it.
        assertStrictEquals(
            await nextFrame(reader), HEARTBEAT_FRAME,
        );
        assertEquals(
            await reader.read(), { done: true, value: undefined },
        );
    });
});

Deno.test(
    "a co-member's stream is 403 to an organization admin",
    async () => {
        const db = await servedWorld();
        const response = await handleRequest(db, streamRequest(
            MEMBER, await organizationToken(ADMIN, STARK),
        ));
        assertStrictEquals(response.status, 403);
        assertEquals(await response.json(), {
            error: "forbidden: a stream is its own identity's",
        });
    },
);

Deno.test(
    'an identity outside the organization is 403 at the fence',
    async () => {
        const db = await servedWorld();
        const response = await handleRequest(db, streamRequest(
            WAYNE_MEMBER, await organizationToken(ADMIN, STARK),
        ));
        assertStrictEquals(response.status, 403);
        assertEquals(await response.json(), {
            error: 'forbidden: GET /identities/' + WAYNE_MEMBER
                + '/notifications names an identity outside'
                + ' this organization',
        });
    },
);

// The fence resolves no organization for this token, so the
// gate asks no role of it: the identity fence and the
// handler's own check are all that stand before another
// identity's stream, and the fence answers first.
Deno.test(
    "another identity's stream is 403 at the fence to a token"
    + ' with no organization',
    async () => {
        const db = await servedWorld();
        const response = await handleRequest(db, streamRequest(
            MEMBER, await streamToken(INVITEE, STARK, []),
        ));
        assertStrictEquals(response.status, 403);
        assertEquals(await response.json(), {
            error: 'forbidden: GET /identities/' + MEMBER
                + '/notifications names an identity outside'
                + ' this organization',
        });
    },
);

Deno.test('the route offers GET alone', () => {
    const row = routes.find(
        (candidate) => routePatternOf(candidate) === STREAM_ROUTE,
    );
    assert(row !== undefined);
    assertEquals(offeredVerbs(row), ['get']);
});
