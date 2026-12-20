import {
    assert,
    assertEquals,
    assertNotStrictEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { memoryDbAdapter, type MemoryDbAdapter } from
    '../api/db-memory.ts';
import { verifyAccessToken } from '../api/access-token.ts';
import { ADDRESS_REQUEST_REFUSED } from
    '../api/forgot-password.ts';
import {
    postPasswordLogin,
    postPasswordSetting,
    postPasswordTicketRequest,
    SignInUnfinishedError,
} from '../client/authentication.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import {
    getSentInvitations,
    postInvitationDelivery,
} from '../client/invitations.ts';
import type { RequestContext } from '../client/request-context.ts';
import { PERSON_NAME_REFUSED } from '../shared/text-rules.ts';
import { RequestError } from '../shared/http-errors.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { MS_PER_SECOND, type Id } from '../shared/types.ts';
import { createAppClient } from '../web-app/app/client.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import {
    IN_PROCESS_ORIGIN,
    inPageMailClient,
} from './in-page-facade.ts';
import { seedUnwrittenInvitee } from './membership-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    seedOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// The client's two verbs for a forgotten password: ask the
// forgot door for a link, and set a password with the token
// a link carries, which answers a session as sign-in does.
// Each link here is minted by a door and read from the mail
// it sends: the forgot door, or an organization admin's
// Resend of an invitation.

const ANN = 'ann@example.com';
const NOBODY = 'nobody@example.com';
const OLD = 'an old password';
const NEW = 'a new passphrase';
// One code point under NEW_PASSWORD_MIN_LENGTH.
const SHORT = 'fourteen chars';
const LINK_START = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
// A link's token: 32 random bytes in unpadded base64url,
// and the hint that the link asks a name.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
// The forgot counter's allowance per address.
const FORGOT_MAIL_LIMIT = 3;
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';

type World = {
    readonly db: MemoryDbAdapter;
    readonly door: ReturnType<typeof inPageMailClient>;
    readonly ctx: RequestContext;
    readonly ann: Id;
};

// A person holding ANN, named `name`, with the old password,
// and a signed-out context over a handler whose mail the
// test holds.
async function world(name: string): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const ann = generateIdentifier();
    await seedPersonIdentity(db, ann, {
        name, email: ANN, phone: '', bio: '',
    });
    await seedIdentityCredential(
        db, ann, generateIdentifier(), {
            identity_id: ann,
            kind: 'password',
            status: 'set',
            at: '2026-06-03T00:00:00.000000Z',
        },
        await testHashPassword(OLD),
    );
    const door = inPageMailClient(db);
    return { db, door, ctx: door.client.requestContext(''), ann };
}

// A person invited to ANN by Alpha's organization admin who
// holds no identity PII, as an invitation of a new address
// leaves them, and `resend`, that organization admin's Resend
// of the invitation, which mails ANN a link.
async function inviteeWorld(): Promise<World & {
    readonly resend: () => Promise<unknown>;
}> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const organization = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    const ann = await seedUnwrittenInvitee(
        db, organization, ANN, SEATED_AT,
    );
    const door = inPageMailClient(db);
    const admin = door.client.requestContext(
        await organizationToken(ADMIN, organization),
    );
    const resend = async (): Promise<unknown> => {
        const [held] = await getSentInvitations(admin, 'pending');
        assert(held !== undefined, 'the invitation is listed');
        return postInvitationDelivery(admin, held.message);
    };
    return {
        db, door, ctx: door.client.requestContext(''), ann, resend,
    };
}

// The token of the link `ask` mails to ANN, the forgot door
// unless a test names another, and whether the link hints at
// a name.
async function linkOf(
    fx: World,
    ask: () => Promise<unknown> = () =>
        postPasswordTicketRequest(fx.ctx, ANN),
): Promise<{ token: string; nameHint: boolean }> {
    const before = fx.door.sender.messages.length;
    await ask();
    await fx.door.mail.supervisor.settled();
    const message = fx.door.sender.messages[before];
    assert(message !== undefined, 'the door mailed a link');
    const start = message.text.indexOf(LINK_START);
    assert(start >= 0, 'the message holds a link');
    const link = message.text.slice(start).split(/\s/)[0]!;
    const match = LINK_TOKEN.exec(link);
    if (match === null || match[1] === undefined) {
        throw new Error('no token in the link');
    }
    return { token: match[1], nameHint: match[2] !== undefined };
}

function nowSeconds(): number {
    return Math.floor(Date.now() / MS_PER_SECOND);
}

// A signed-out context whose every request the stand-in
// answers, in order, for the statuses no memory handler
// reaches on demand.
function standInContext(
    answers: readonly Response[],
): { ctx: RequestContext; paths: string[] } {
    const paths: string[] = [];
    let next = 0;
    const fetch: typeof globalThis.fetch = (input) => {
        paths.push(new URL(String(input)).pathname);
        const answer = answers[next];
        next += 1;
        if (answer === undefined) {
            throw new Error('the stand-in has no answer left');
        }
        return Promise.resolve(answer);
    };
    const client = createAppClient(
        createHttpFacade(IN_PROCESS_ORIGIN, fetch, TEST_GIT_SHA),
    );
    return { ctx: client.requestContext(''), paths };
}

Deno.test('a ticket request answers 202 for a known address'
    + ' and an unknown one, and mails one link', async () => {
    const fx = await world('Ann');
    const known = await postPasswordTicketRequest(fx.ctx, ANN);
    const unknown = await postPasswordTicketRequest(fx.ctx, NOBODY);
    await fx.door.mail.supervisor.settled();
    for (const answered of [known, unknown]) {
        assertStrictEquals(answered.query('status').toNumber(), 202);
        assertEquals(answered.body().toValue(), {});
    }
    const messages = fx.door.sender.messages;
    assertStrictEquals(messages.length, 1);
    assertStrictEquals(messages[0]!.to, ANN);
    assert(messages[0]!.text.includes(LINK_START));
});

Deno.test('a ticket request the door refuses throws'
    + ' RequestError with its status and words', async () => {
    const fx = await world('Ann');
    const malformed = await assertRejects(
        () => postPasswordTicketRequest(fx.ctx, ' '),
        RequestError,
    );
    assertStrictEquals(malformed.status, 400);
    assertStrictEquals(
        malformed.message, ADDRESS_REQUEST_REFUSED + ' ()',
    );
    for (let asked = 0; asked < FORGOT_MAIL_LIMIT; asked += 1) {
        await postPasswordTicketRequest(fx.ctx, NOBODY);
    }
    const capped = await assertRejects(
        () => postPasswordTicketRequest(fx.ctx, NOBODY),
        RequestError,
    );
    assertStrictEquals(capped.status, 429);
    assertStrictEquals(capped.message, 'too many requests ()');
    await fx.door.mail.supervisor.settled();
    assertEquals(fx.door.sender.messages, []);
});

Deno.test('a mailed link sets the password and answers a'
    + ' session whose access token verifies', async () => {
    const fx = await world('Ann');
    const { token, nameHint } = await linkOf(fx);
    assertStrictEquals(nameHint, false);
    const session = await postPasswordSetting(
        fx.ctx, token, NEW, undefined,
    );
    assert(session !== null, 'the link answers a session');
    const verified = await verifyAccessToken(
        session.accessToken, nowSeconds(),
    );
    assert(verified.valid, 'the access token verifies');
    assertStrictEquals(verified.claims.sub, fx.ann);
    assertStrictEquals(verified.claims.name, 'Ann');
    assertNotStrictEquals(
        await postPasswordLogin(fx.ctx, ANN, NEW), null,
    );
    assertStrictEquals(
        await postPasswordLogin(fx.ctx, ANN, OLD), null,
    );
});

Deno.test('a spent link answers null', async () => {
    const fx = await world('Ann');
    const { token } = await linkOf(fx);
    assertNotStrictEquals(
        await postPasswordSetting(fx.ctx, token, NEW, undefined),
        null,
    );
    assertStrictEquals(
        await postPasswordSetting(
            fx.ctx, token, NEW + ' again', undefined,
        ),
        null,
    );
    assertNotStrictEquals(
        await postPasswordLogin(fx.ctx, ANN, NEW), null,
    );
});

Deno.test('a person with no identity PII who gives no name is'
    + ' refused 400, and the link still sets a name', async () => {
    const fx = await inviteeWorld();
    const { token, nameHint } = await linkOf(fx, fx.resend);
    assertStrictEquals(nameHint, true);
    const refused = await assertRejects(
        () => postPasswordSetting(fx.ctx, token, NEW, undefined),
        RequestError,
    );
    assertStrictEquals(refused.status, 400);
    assertStrictEquals(
        refused.message, PERSON_NAME_REFUSED + ' ()',
    );
    const session = await postPasswordSetting(
        fx.ctx, token, NEW, 'Ann Lee',
    );
    assert(session !== null, 'the link answers a session');
    const verified = await verifyAccessToken(
        session.accessToken, nowSeconds(),
    );
    assert(verified.valid, 'the access token verifies');
    assertStrictEquals(verified.claims.name, 'Ann Lee');
});

Deno.test('an empty name is no name: a named person sets the'
    + ' password with it, a person with no identity PII is'
    + ' refused', async () => {
    const named = await world('Ann');
    const { token } = await linkOf(named);
    assertNotStrictEquals(
        await postPasswordSetting(named.ctx, token, NEW, ''),
        null,
    );
    const nameless = await inviteeWorld();
    const { token: blank } = await linkOf(nameless, nameless.resend);
    const refused = await assertRejects(
        () => postPasswordSetting(nameless.ctx, blank, NEW, ''),
        RequestError,
    );
    assertStrictEquals(refused.status, 400);
    assertStrictEquals(
        refused.message, PERSON_NAME_REFUSED + ' ()',
    );
});

Deno.test('a name for a named person is refused 400, and the'
    + ' link still sets the password', async () => {
    const fx = await world('Ann');
    const { token } = await linkOf(fx);
    const refused = await assertRejects(
        () => postPasswordSetting(fx.ctx, token, NEW, 'Ann Lee'),
        RequestError,
    );
    assertStrictEquals(refused.status, 400);
    assertStrictEquals(
        refused.message, 'the name is already set ()',
    );
    assertNotStrictEquals(
        await postPasswordSetting(fx.ctx, token, NEW, undefined),
        null,
    );
});

Deno.test('a password under the minimum is refused 400, and'
    + ' the link still sets one', async () => {
    const fx = await world('Ann');
    const { token } = await linkOf(fx);
    const refused = await assertRejects(
        () => postPasswordSetting(fx.ctx, token, SHORT, undefined),
        RequestError,
    );
    assertStrictEquals(refused.status, 400);
    assertStrictEquals(
        refused.message,
        'a new password is at least 15 characters ()',
    );
    assertNotStrictEquals(
        await postPasswordSetting(fx.ctx, token, NEW, undefined),
        null,
    );
});

Deno.test('a contended or throttled authorize throws'
    + ' RequestError with its status and words', async () => {
    for (const [status, error] of [
        [409, 'set-password contended'],
        [429, 'too many requests'],
    ] as const) {
        const { ctx, paths } = standInContext([
            Response.json({ error }, { status }),
        ]);
        const refused = await assertRejects(
            () => postPasswordSetting(ctx, 'token', NEW, undefined),
            RequestError,
        );
        assertStrictEquals(refused.status, status);
        assertStrictEquals(refused.message, error + ' ()');
        assertEquals(paths, ['/api/authentication/authorize']);
    }
});

// Authorize answered 200, so the password is set and the
// link spent; the code it answered was then refused or
// failed at the token door. The person signs in with the
// new password, so the verb says that, not "try again".
const SET_THEN = (token: Response): Response[] => [
    new Response(null, {
        status: 200,
        headers: { 'authentication-info': 'code="a-code"' },
    }),
    token,
];

for (const [refusal, token] of [
    ['a 401', () => Response.json(
        { error: 'invalid_grant' }, { status: 401 },
    )],
    ['a fault', () => Response.json(
        { error: 'internal' }, { status: 500 },
    )],
] as const) {
    Deno.test(refusal + ' from the token door after a set throws'
        + ' SignInUnfinishedError', async () => {
        const { ctx, paths } = standInContext(SET_THEN(token()));
        await assertRejects(
            () => postPasswordSetting(ctx, 'token', NEW, undefined),
            SignInUnfinishedError,
        );
        assertEquals(paths, [
            '/api/authentication/authorize',
            '/api/authentication/token',
        ]);
    });
}

Deno.test('a network failure at the token door after a set'
    + ' throws SignInUnfinishedError', async () => {
    const paths: string[] = [];
    const fetch: typeof globalThis.fetch = (input) => {
        paths.push(new URL(String(input)).pathname);
        return paths.length === 1
            ? Promise.resolve(SET_THEN(new Response(null))[0]!)
            : Promise.reject(new TypeError('Failed to fetch'));
    };
    const ctx = createAppClient(
        createHttpFacade(IN_PROCESS_ORIGIN, fetch, TEST_GIT_SHA),
    ).requestContext('');
    await assertRejects(
        () => postPasswordSetting(ctx, 'token', NEW, undefined),
        SignInUnfinishedError,
    );
    assertStrictEquals(paths.length, 2);
});

// Sign-in shares the two doors and keeps its answers: a 401
// at either is a wrong password, null; a fault throws as the
// door's refusal.
Deno.test('sign-in still answers null on a 401 from the token'
    + ' door and throws its fault', async () => {
    const refused = standInContext(SET_THEN(Response.json(
        { error: 'invalid_grant' }, { status: 401 },
    )));
    assertStrictEquals(
        await postPasswordLogin(refused.ctx, ANN, OLD), null,
    );
    const faulted = standInContext(SET_THEN(Response.json(
        { error: 'internal' }, { status: 500 },
    )));
    const fault = await assertRejects(
        () => postPasswordLogin(faulted.ctx, ANN, OLD),
        RequestError,
    );
    assertStrictEquals(fault.status, 500);
});
