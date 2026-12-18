import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import type { MailMessage } from '../api/mail.ts';
import { buildMembers } from '../api/mock-data/members.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';
import { RING_FRAME } from '../shared/notification-frames.ts';
import {
    ADMIN_EMAIL,
    adminToken,
    type Origin,
    passwordOf,
    startOrigin,
} from './browser/fixtures.ts';
import { fetchDiscardingBody } from
    './fixtures/fetch-discarding-body.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    nextFrame,
    readerPastOpen,
    withinDeadline,
} from './fixtures/notification-stream.ts';
import { partBodiesOf } from './http-fixtures.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';

// The list route the API actually exposes: there is no
// /api/organizations/ collection, so the origin proves
// itself on the seats route tests/api-human-members.ts
// reads, in the same organization adminToken() scopes to.
const MEMBERS_PATH = '/api/organizations/'
    + STARK_ORGANIZATION + '/memberships/?state=accepted';

Deno.test('the in-process origin serves the seeded API',
async () => {
    const staticRoot = Deno.makeTempDirSync({
        prefix: 'fusion-origin-',
    });
    Deno.env.set('FA_STATIC_ROOT', staticRoot);
    const origin = await startOrigin({ commit: TEST_COMMIT });
    try {
        assert(
            passwordOf(origin.credentials, ADMIN_EMAIL)
                .length > 0,
        );
        const operationId = generateIdentifier();
        const anonymous = await fetchDiscardingBody(
            origin.baseUrl + MEMBERS_PATH,
            {
                headers: { 'operation-id': operationId },
            },
        );
        assertStrictEquals(anonymous.status, 401);
        const bearer = await fetch(
            origin.baseUrl + MEMBERS_PATH,
            { headers: {
                Authorization: 'Bearer '
                    + await adminToken(),
                'operation-id': generateIdentifier(),
            } },
        );
        assertStrictEquals(bearer.status, 200);
        const rows = await partBodiesOf<{
            identity_id: string;
        }>(bearer);
        assert(rows.length > 0);
    } finally {
        await origin.close();
        Deno.removeSync(staticRoot, { recursive: true });
    }
});

const IDEAS_PATH = '/api/organizations/'
    + STARK_ORGANIZATION + '/ideas/';

async function ideaHeaders(): Promise<Record<string, string>> {
    return {
        Authorization: 'Bearer ' + await adminToken(),
        'operation-id': generateIdentifier(),
    };
}

async function getIdeaStatus(
    origin: Origin, ideaId: string,
): Promise<number> {
    const response = await fetchDiscardingBody(
        origin.baseUrl + IDEAS_PATH + ideaId,
        { headers: await ideaHeaders() },
    );
    return response.status;
}

async function putIdeaStatus(
    origin: Origin, ideaId: string,
): Promise<number> {
    const response = await fetchDiscardingBody(
        origin.baseUrl + IDEAS_PATH + ideaId,
        {
            method: 'PUT',
            headers: {
                ...await ideaHeaders(),
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                title: 'Written through one origin',
                position: 1,
                problem_statement: 'p',
                target_users: 't',
                proposed_solution: 's',
                expected_outcome: 'o',
                success_metrics: 'm',
                state: 'active',
            }),
        },
    );
    return response.status;
}

// One origin for one body, closed whatever the body does.
async function withOrigin(
    body: (origin: Origin) => Promise<void>,
): Promise<void> {
    const origin = await startOrigin({ commit: TEST_COMMIT });
    try {
        await body(origin);
    } finally {
        await origin.close();
    }
}

// Every origin is a world of its own, whatever the
// fixture shares to start one: an idea written through
// one is read through no other, neither one open beside
// it nor one opened after.
Deno.test('a write through one origin is read through no other',
async () => {
    const staticRoot = Deno.makeTempDirSync({
        prefix: 'fusion-origin-',
    });
    try {
        Deno.env.set('FA_STATIC_ROOT', staticRoot);
        const ideaId = generateIdentifier();
        await withOrigin(async (written) => {
            await withOrigin(async (beside) => {
                assertStrictEquals(
                    await putIdeaStatus(written, ideaId), 201,
                );
                assertStrictEquals(
                    await getIdeaStatus(written, ideaId), 200,
                );
                assertStrictEquals(
                    await getIdeaStatus(beside, ideaId), 404,
                );
            });
            await withOrigin(async (after) => {
                assertStrictEquals(
                    await getIdeaStatus(after, ideaId), 404,
                );
            });
        });
    } finally {
        Deno.removeSync(staticRoot, { recursive: true });
    }
});

// Each origin's listener holds a mail of the origin's own,
// over a sender that records: a browser test reads the
// link a page asked for from `sender`, once the mail's
// supervised work has settled.
Deno.test('every origin records its own mail', async () => {
    const staticRoot = Deno.makeTempDirSync({
        prefix: 'fusion-origin-',
    });
    try {
        Deno.env.set('FA_STATIC_ROOT', staticRoot);
        const message: MailMessage = {
            to: 'ann@example.com',
            purpose: 'password-reset',
            subject: 'A subject',
            text: 'A text.',
        };
        await withOrigin(async (sent) => {
            await withOrigin(async (beside) => {
                assertStrictEquals(
                    sent.mail.publicOrigin, MAIL_TEST_ORIGIN,
                );
                assertEquals(
                    await sent.mail.sender.postMailMessage(message),
                    { kind: 'sent' },
                );
                await sent.mail.supervisor.settled();
                assertEquals(sent.sender.messages, [message]);
                assertEquals(beside.sender.messages, []);
            });
        });
    } finally {
        Deno.removeSync(staticRoot, { recursive: true });
    }
});

const ADMIN_ID = buildMembers().find(
    (member) => member.email === ADMIN_EMAIL,
)!.id;
// A ring or a stream's end arrives in milliseconds; past
// this a wait fails by name.
const FRAME_WAIT_MS = 5_000;

// The admin's notification stream on one origin, past its
// open frame, for one body; cancelled however it ends.
async function withAdminStream(
    body: (
        origin: Origin,
        reader: ReadableStreamDefaultReader<Uint8Array>,
    ) => Promise<void>,
): Promise<void> {
    const staticRoot = Deno.makeTempDirSync({
        prefix: 'fusion-origin-',
    });
    try {
        Deno.env.set('FA_STATIC_ROOT', staticRoot);
        await withOrigin(async (origin) => {
            const reader = await readerPastOpen(await fetch(
                origin.baseUrl + '/api/identities/' + ADMIN_ID
                    + '/notifications',
                { headers: await ideaHeaders() },
            ));
            try {
                await body(origin, reader);
            } finally {
                await reader.cancel();
            }
        });
    } finally {
        Deno.removeSync(staticRoot, { recursive: true });
    }
}

// The hub's release ends the stream after what it already
// sent: a ring the muted write let through would come
// first.
Deno.test('a write inside withBellMuted rings no stream',
async () => {
    await withAdminStream(async (origin, reader) => {
        assertStrictEquals(
            await origin.withBellMuted(() =>
                putIdeaStatus(origin, generateIdentifier())),
            201,
        );
        origin.db.notifications.release();
        assertStrictEquals(
            (await withinDeadline(
                reader.read(), 'no end', FRAME_WAIT_MS,
            )).done,
            true,
        );
    });
});

// A body that succeeds unmutes as it ends: the next write
// rings.
Deno.test('the bell rings again after a body that succeeds',
async () => {
    await withAdminStream(async (origin, reader) => {
        assertStrictEquals(
            await origin.withBellMuted(() =>
                putIdeaStatus(origin, generateIdentifier())),
            201,
        );
        assertStrictEquals(
            await putIdeaStatus(origin, generateIdentifier()),
            201,
        );
        assertStrictEquals(
            await withinDeadline(
                nextFrame(reader), 'no ring', FRAME_WAIT_MS,
            ),
            RING_FRAME,
        );
    });
});

// A body inside another is refused, which fails the outer
// body; the bell rings again once it has.
Deno.test('a mute refuses a nested body and ends with its own',
async () => {
    await withAdminStream(async (origin, reader) => {
        await assertRejects(
            () => origin.withBellMuted(() =>
                origin.withBellMuted(() => Promise.resolve())),
            Error,
            'the bell is already muted',
        );
        assertStrictEquals(
            await putIdeaStatus(origin, generateIdentifier()),
            201,
        );
        assertStrictEquals(
            await withinDeadline(
                nextFrame(reader), 'no ring', FRAME_WAIT_MS,
            ),
            RING_FRAME,
        );
    });
});
