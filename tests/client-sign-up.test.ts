import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    postSignUp,
    postSignUpRequest,
    SignInUnfinishedError,
} from '../client/authentication.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import type { RequestContext } from '../client/request-context.ts';
import { RequestError } from '../shared/http-errors.ts';
import { createAppClient } from '../web-app/app/client.ts';
import { recordingFetch } from './fixtures/recording-fetch.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { IN_PROCESS_ORIGIN } from './in-page-facade.ts';

// The client's two verbs for a stranger's sign-up. The doors
// are not here yet, so a recorder stands in for them and
// answers what each test names, in order.

const ADDRESS = 'stranger@example.com';
const TOKEN = 'a-signed-sign-up-token';
const PASSWORD = 'pass:phrase \u00e9\u00fc \u2603';
const NAME = 'Sam Stranger';
const ORGANIZATION_NAME = 'Strangers Incorporated';
const CODE = 'an-authorization-code';
const ACCESS_TOKEN = 'an-access-token';
const REFUSED = 'refused';

function json(
    status: number,
    body: unknown,
    authenticationInfo?: string,
): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'content-type': 'application/json',
            ...(authenticationInfo === undefined
                ? {}
                : { 'authentication-info': authenticationInfo }),
        },
    });
}

function authorized(): Response {
    return json(200, {}, 'code="' + CODE + '"');
}

function granted(): Response {
    return json(
        200, {}, 'access_token="' + ACCESS_TOKEN + '"',
    );
}

type Fixture = {
    readonly ctx: RequestContext;
    readonly sent: ReturnType<typeof recordingFetch>['sent'];
    readonly authorizations: (string | null)[];
};

function fixture(answers: readonly Response[]): Fixture {
    const authorizations: (string | null)[] = [];
    let next = 0;
    const recorder = recordingFetch((input, init) => {
        const request = new Request(input, init);
        authorizations.push(request.headers.get('authorization'));
        const answer = answers[next];
        next += 1;
        if (answer === undefined) {
            throw new Error('the recorder has no answer left');
        }
        return Promise.resolve(answer);
    });
    const client = createAppClient(
        createHttpFacade(
            IN_PROCESS_ORIGIN, recorder.fetch, TEST_GIT_SHA,
        ),
    );
    return {
        ctx: client.requestContext(''),
        sent: recorder.sent,
        authorizations,
    };
}

Deno.test('asking for a link posts the address alone', async () => {
    const fx = fixture([json(202, {})]);
    const answered = await postSignUpRequest(fx.ctx, ADDRESS);
    assertStrictEquals(answered.query('status').toNumber(), 202);
    assertStrictEquals(fx.sent.length, 1);
    const request = fx.sent[0]!;
    assertStrictEquals(request.method, 'POST');
    assertStrictEquals(
        request.path, '/api/authentication/sign-ups/',
    );
    assertEquals(
        JSON.parse(request.body!), { email: ADDRESS },
    );
    assertStrictEquals(fx.authorizations[0], null);
    for (const status of [429, 503]) {
        const refused = fixture([json(status, { error: REFUSED })]);
        const error = await assertRejects(
            () => postSignUpRequest(refused.ctx, ADDRESS),
            RequestError,
        );
        assertStrictEquals(error.status, status);
    }
});

Deno.test('finishing sends the token and password on the'
    + ' credential line', async () => {
    const fx = fixture([authorized(), granted()]);
    const session = await postSignUp(
        fx.ctx, TOKEN, PASSWORD, NAME, ORGANIZATION_NAME,
    );
    assert(session !== null, 'the link answers a session');
    assertStrictEquals(session.accessToken, ACCESS_TOKEN);
    const authorize = fx.sent[0]!;
    assertStrictEquals(authorize.method, 'POST');
    assertStrictEquals(
        authorize.path, '/api/authentication/authorize',
    );
    const body = JSON.parse(authorize.body!);
    assertStrictEquals(body.method, 'sign-up');
    assertStrictEquals(body.name, NAME);
    assertStrictEquals(body.organization_name, ORGANIZATION_NAME);
    assertStrictEquals(body.code_challenge_method, 'S256');
    assert(typeof body.code_challenge === 'string');
    const line = fx.authorizations[0]!;
    assert(line.startsWith('Basic '));
    assertStrictEquals(
        new TextDecoder().decode(
            Uint8Array.from(
                atob(line.slice('Basic '.length)),
                (c) => c.charCodeAt(0),
            ),
        ),
        TOKEN + ':' + PASSWORD,
    );
    assert(!authorize.body!.includes(TOKEN));
    assert(!authorize.body!.includes(PASSWORD));
});

Deno.test('a refused link answers null', async () => {
    const fx = fixture([json(401, { error: REFUSED })]);
    assertStrictEquals(
        await postSignUp(
            fx.ctx, TOKEN, PASSWORD, NAME, ORGANIZATION_NAME,
        ),
        null,
    );
    assertStrictEquals(fx.sent.length, 1);
});

Deno.test('a sign-in that stops after it is said so', async () => {
    const fx = fixture([
        authorized(), json(401, { error: REFUSED }),
    ]);
    await assertRejects(
        () => postSignUp(
            fx.ctx, TOKEN, PASSWORD, NAME, ORGANIZATION_NAME,
        ),
        SignInUnfinishedError,
    );
});
