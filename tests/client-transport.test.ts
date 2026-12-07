import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    createHttpFacade,
    type TransportClient,
} from '../client/http-facade.ts';
import { createRefreshMutex } from
    '../client/session-refresh-mutex.ts';
import {
    RequestError,
    UnauthorizedError,
} from '../shared/http-errors.ts';
import { joinParts } from '../shared/http-message/multipart.ts';
import { HttpMessageError } from '../shared/http-message/types.ts';
import { recordingFetch } from './fixtures/recording-fetch.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { claimToken } from './token-fixtures.ts';

const NO_SESSION = {
    runSingleFlightRefresh: () => Promise.resolve(null),
    putSessionToken: () => {},
    navigateToAuth: () => {},
};

function scripted(
    answer: () => Response,
): typeof fetch {
    return () => Promise.resolve(answer());
}

Deno.test('every API request carries the build user-agent',
async () => {
    const userAgents: (string | null)[] = [];
    const capture: typeof fetch = (_input, init) => {
        userAgents.push(new Headers(init?.headers).get('user-agent'));
        return Promise.resolve(Response.json({}));
    };
    const facade = createHttpFacade(
        'http://x', capture, TEST_GIT_SHA,
    )(NO_SESSION);
    await facade.GET('ideas/a', 't');
    await facade.PUT('ideas/a', { title: 'a' }, 't');
    await facade.POST('ideas/', { title: 'b' }, 't');
    const token = 'fusion-angle/' + TEST_GIT_SHA;
    assertEquals(userAgents, [token, token, token]);
});

Deno.test('a document read is the whole message', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response('{"id":"a","name":"Zoë"}', {
            status: 200,
            headers: {
                'content-type': 'application/json',
                etag: '"HeadHeadHeadHeadHeadHQ"',
                'operation-id': 'OpOpOpOpOpOpOpOpOpOpOQ',
            },
        })), TEST_GIT_SHA)(NO_SESSION);
    const message = await facade.GET<{ id: string, name: string }>(
        'ideas/a', 'token',
    );
    assertStrictEquals(message.query('status').toNumber(), 200);
    assertStrictEquals(
        message.query('header.etag').toText(),
        '"HeadHeadHeadHeadHeadHQ"',
    );
    assertStrictEquals(
        message.query('header.operation-id').toText(),
        'OpOpOpOpOpOpOpOpOpOpOQ',
    );
    assertEquals(
        message.body().toValue(), { id: 'a', name: 'Zoë' },
    );
});

Deno.test('the transport holds octets, not text', async () => {
    const bytes = new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a,
        0x22, 0xc3, 0xa9, 0x22, 0x7d]); // {"a":"é"}
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(bytes, {
            headers: { 'content-type': 'application/json' },
        })), TEST_GIT_SHA)(NO_SESSION);
    const message = await facade.GET('x', 'token');
    assertEquals(message.body().toBytes(), bytes);
});

Deno.test('a proxy-coded response still reads its value',
async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response('{"a":1}', {
            headers: {
                'content-type': 'application/json',
                'content-encoding': 'gzip',
                'content-length': '27',
            },
        })), TEST_GIT_SHA)(NO_SESSION);
    const message = await facade.GET<{ a: number }>('x', 't');
    assertEquals(message.body().toValue(), { a: 1 });
    assertStrictEquals(
        message.query('header.content-encoding').exists(),
        false,
    );
    assertStrictEquals(
        message.query('header.content-length').exists(),
        false,
    );
});

Deno.test('a collection read splits its parts', async () => {
    const part = (id: string) => 'HTTP/1.1 200 \r\n'
        + 'content-length: 10\r\n'
        + 'content-type: application/json\r\n'
        + 'etag: "' + id + '"\r\n'
        + '\r\n{"id":"' + id + '"}';
    const boundary = '0e2c7a44-8f6b-4c1e-9d3a-2b5f7e9c1a00';
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(joinParts([part('a'), part('b')], boundary), {
            headers: {
                'content-type':
                    'multipart/mixed; boundary=' + boundary,
            },
        })), TEST_GIT_SHA)(NO_SESSION);
    const parts = await facade.GETCollection<{ id: string }>(
        'ideas/', 't',
    );
    assertEquals(
        parts.map((p) => p.body().toValue().id), ['a', 'b'],
    );
    assertEquals(
        parts.map((p) => p.query('header.etag').toText()),
        ['"a"', '"b"'],
    );
});

Deno.test('an empty collection is no parts', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(null, { status: 204 })), TEST_GIT_SHA)(NO_SESSION);
    assertEquals(await facade.GETCollection('ideas/', 't'), []);
});

// A part is framed by its content-length in octets; a body
// decoded as text before the split would count 'é' once
// and misframe every part after it.
Deno.test('a part keeps its non-ASCII octets', async () => {
    const body = '{"name":"Zoë"}';
    const octets = new TextEncoder().encode(body).byteLength;
    const part = 'HTTP/1.1 200 \r\n'
        + 'content-length: ' + octets + '\r\n'
        + 'content-type: application/json\r\n'
        + '\r\n' + body;
    const boundary = '0e2c7a44-8f6b-4c1e-9d3a-2b5f7e9c1a00';
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(joinParts([part, part], boundary), {
            headers: {
                'content-type':
                    'multipart/mixed; boundary=' + boundary,
            },
        })), TEST_GIT_SHA)(NO_SESSION);
    const parts = await facade.GETCollection<{ name: string }>(
        'identities/', 't',
    );
    assertEquals(
        parts.map((p) => p.body().toValue().name), ['Zoë', 'Zoë'],
    );
});

Deno.test('a refusal still throws with its status',
async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        Response.json(
            { error: 'If-Match does not match' },
            { status: 412 },
        )), TEST_GIT_SHA)(NO_SESSION);
    const error = await assertRejects(
        () => facade.PUT('ideas/a', {}, 't'),
        RequestError,
        'If-Match does not match',
    );
    assertStrictEquals(error.status, 412);
});

Deno.test('an unauthenticated POST answers whatever it was'
    + ' answered', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        Response.json({ error: 'invalid_grant' }, {
            status: 401,
            headers: { 'authentication-info': 'x="y"' },
        })), TEST_GIT_SHA)(NO_SESSION);
    const message = await facade.POSTUnauthenticated(
        'authentication/token', { grant_type: 'refresh' },
    );
    assertStrictEquals(message.query('status').toNumber(), 401);
});

Deno.test('an error carries the response it was answered',
async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        Response.json(
            { error: 'If-Match does not match' },
            { status: 412, headers: { etag: '"NewHead"' } },
        )), TEST_GIT_SHA)(NO_SESSION);
    const error = await assertRejects(
        () => facade.PUT('ideas/a', {}, 't'),
        RequestError,
        'If-Match does not match',
    );
    assertStrictEquals(
        error.response.query('header.etag').toText(),
        '"NewHead"',
    );
    assertStrictEquals(
        error.response.query('status').toNumber(), 412,
    );
});

Deno.test('a collection answer without a content-type is refused',
async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(new TextEncoder().encode('{}'), {
            status: 200,
        })), TEST_GIT_SHA)(NO_SESSION);
    await assertRejects(
        () => facade.GETCollection('ideas/', 't'),
        HttpMessageError,
        'no content-type',
    );
});

Deno.test('a search sends QUERY with its JSON body', async () => {
    const contentTypes: (string | null)[] = [];
    const recording = recordingFetch((input, init) => {
        const request = new Request(input, init);
        contentTypes.push(request.headers.get('content-type'));
        return Promise.resolve(new Response(null, { status: 204 }));
    });
    const facade = createHttpFacade(
        'http://x', recording.fetch, TEST_GIT_SHA,
    )(NO_SESSION);
    await facade.QUERY('ideas/', { q: 'ap' }, 't');
    assertEquals(
        recording.sent.map((row) => [row.method, row.path, row.body]),
        [['QUERY', '/api/ideas/', '{"q":"ap"}']],
    );
    assertEquals(contentTypes, ['application/json']);
});

Deno.test('a search that matches nothing is no parts', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(null, { status: 204 })), TEST_GIT_SHA)(NO_SESSION);
    assertEquals(
        await facade.QUERY('ideas/', { q: 'ap' }, 't'), [],
    );
});

Deno.test('a search splits its matching parts', async () => {
    const part = (id: string) => 'HTTP/1.1 200 \r\n'
        + 'content-length: 10\r\n'
        + 'content-type: application/json\r\n'
        + '\r\n{"id":"' + id + '"}';
    const boundary = '0e2c7a44-8f6b-4c1e-9d3a-2b5f7e9c1a00';
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(joinParts([part('a'), part('b')], boundary), {
            headers: {
                'content-type':
                    'multipart/mixed; boundary=' + boundary,
            },
        })), TEST_GIT_SHA)(NO_SESSION);
    const parts = await facade.QUERY<{ id: string }>(
        'ideas/', { q: 'ap' }, 't',
    );
    assertEquals(
        parts.map((p) => p.body().toValue().id), ['a', 'b'],
    );
});

Deno.test('a refused search throws with its status', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        Response.json(
            { error: 'q must be a string' },
            { status: 400 },
        )), TEST_GIT_SHA)(NO_SESSION);
    const error = await assertRejects(
        () => facade.QUERY('ideas/', { q: 'ap' }, 't'),
        RequestError,
        'q must be a string',
    );
    assertStrictEquals(error.status, 400);
});

// The streaming GET. Its 401 is answered where every other
// request's is, by one refresh and one more request; what
// is left is a value the caller reads, never a throw and
// never a navigation.

const STREAM = 'identities/a/notifications';
const STREAM_PATH = '/api/' + STREAM;
const TOKEN_PATH = '/api/authentication/token';

// A client that holds a session: the transport's refresh
// runs at once, and each token it puts and each navigation
// it asks for is kept.
function recordingSession(): {
    readonly client: TransportClient;
    readonly tokens: string[];
    readonly navigations: string[];
} {
    const tokens: string[] = [];
    const navigations: string[] = [];
    return {
        client: {
            runSingleFlightRefresh: (refresh) => refresh(),
            putSessionToken: (token) => {
                tokens.push(token);
            },
            navigateToAuth: () => {
                navigations.push('auth');
            },
        },
        tokens,
        navigations,
    };
}

type SentCall = {
    readonly method: string | undefined;
    readonly path: string;
    readonly bearer: string | null;
    readonly signal: AbortSignal | null | undefined;
};

// A fetch that answers its calls in order and keeps what
// each was sent. A call past the script rejects, so a
// request too many fails the test that made it.
function sequenced(answers: readonly Response[]): {
    readonly fetch: typeof fetch;
    readonly calls: SentCall[];
} {
    const calls: SentCall[] = [];
    return {
        fetch: (input, init) => {
            const answer = answers[calls.length];
            calls.push({
                method: init?.method,
                path: new URL(String(input)).pathname,
                bearer: new Headers(init?.headers)
                    .get('authorization'),
                signal: init?.signal,
            });
            return answer === undefined
                ? Promise.reject(new Error('an unscripted request'))
                : Promise.resolve(answer);
        },
        calls,
    };
}

function sent(calls: readonly SentCall[]): unknown[] {
    return calls.map((call) => [call.method, call.path, call.bearer]);
}

// The bearer gate's refusal of a token it will not take.
function unauthorized(): Response {
    return Response.json({ error: 'invalid_token' }, {
        status: 401,
        headers: {
            'www-authenticate':
                'Bearer realm="api", error="invalid_token"',
        },
    });
}

function refreshGranted(access: string): Response {
    return Response.json({ token_type: 'Bearer' }, {
        headers: {
            'authentication-info': 'access_token="' + access + '"',
        },
    });
}

function refreshRefused(): Response {
    return Response.json({ error: 'invalid_grant' }, { status: 401 });
}

// A stream's 200: a body that stays open and says nothing.
function openStream(): Response {
    return new Response(new ReadableStream<Uint8Array>(), {
        headers: { 'content-type': 'text/event-stream' },
    });
}

Deno.test('a stream refreshes once on 401 and reopens', async () => {
    const opened = openStream();
    const script = sequenced([
        unauthorized(), refreshGranted('fresh'), opened,
    ]);
    const session = recordingSession();
    const facade = createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )(session.client);
    const signal = new AbortController().signal;
    const stream = await facade.GETStream(STREAM, 'dead', signal);
    assert(stream.kind === 'open', stream.kind);
    try {
        assertStrictEquals(
            stream.message.query('status').toNumber(), 200,
        );
        assertStrictEquals(
            stream.message.query('header.content-type').toText(),
            'text/event-stream',
        );
        // The body is the response's own, with no reader on
        // it and nothing read: it is the caller's.
        assertStrictEquals(stream.body, opened.body);
        assertStrictEquals(stream.body.locked, false);
        assertStrictEquals(opened.bodyUsed, false);
        assertEquals(sent(script.calls), [
            ['GET', STREAM_PATH, 'Bearer dead'],
            ['POST', TOKEN_PATH, null],
            ['GET', STREAM_PATH, 'Bearer fresh'],
        ]);
        // The signal aborts the stream's own two requests,
        // and never the refresh, which is every waiting
        // request's.
        assertEquals(
            script.calls.map((call) => call.signal === signal),
            [true, false, true],
        );
        assertEquals(session.tokens, ['fresh']);
        assertEquals(session.navigations, []);
    } finally {
        await stream.body.cancel();
    }
});

// The loop's bound: a refresh buys one more request and no
// second refresh, so the 401 that follows it stands, as it
// does for every other request. It is no session's end: the
// refresh was taken.
Deno.test('a second 401 after the refresh is refused', async () => {
    const script = sequenced([
        unauthorized(), refreshGranted('fresh'), unauthorized(),
    ]);
    const session = recordingSession();
    const stream = await createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )(session.client).GETStream(
        STREAM, 'dead', new AbortController().signal,
    );
    assertStrictEquals(stream.kind, 'refused');
    assertStrictEquals(stream.message.query('status').toNumber(), 401);
    assertEquals(sent(script.calls), [
        ['GET', STREAM_PATH, 'Bearer dead'],
        ['POST', TOKEN_PATH, null],
        ['GET', STREAM_PATH, 'Bearer fresh'],
    ]);
    assertEquals(session.tokens, ['fresh']);
    assertEquals(session.navigations, []);
});

// A 401 whose body stays open, as one whose octets have
// not all arrived does, and says when it is let go.
function heldUnauthorized(cancelled: () => void): Response {
    return new Response(
        new ReadableStream<Uint8Array>({ cancel: cancelled }),
        {
            status: 401,
            headers: {
                'www-authenticate':
                    'Bearer realm="api", error="invalid_token"',
            },
        },
    );
}

// What stood when a body was let go: how many requests had
// been sent, and the tokens the session had been put.
type LetGo = {
    readonly requests: number;
    readonly tokens: readonly string[];
};

// A 401 that a taken refresh replaces is answered to
// nobody, so nobody reads it: the transport lets its body
// go, once, with the fresh token already put and the
// request that replaces it not yet sent. One left open
// holds its connection for as long as the page lives.
Deno.test('a refresh cancels the 401 it replaces', async () => {
    const session = recordingSession();
    const letGo: LetGo[] = [];
    const script = sequenced([
        heldUnauthorized(() => {
            letGo.push({
                requests: script.calls.length,
                tokens: [...session.tokens],
            });
        }),
        refreshGranted('fresh'),
        Response.json({ id: 'a' }),
    ]);
    const message = await createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )(session.client).GET<{ id: string }>('ideas/a', 'dead');
    assertEquals(letGo, [{ requests: 2, tokens: ['fresh'] }]);
    // The requests are the three they were, and the answer
    // is the retry's, whole.
    assertEquals(sent(script.calls), [
        ['GET', '/api/ideas/a', 'Bearer dead'],
        ['POST', TOKEN_PATH, null],
        ['GET', '/api/ideas/a', 'Bearer fresh'],
    ]);
    assertStrictEquals(message.query('status').toNumber(), 200);
    assertEquals(message.body().toValue(), { id: 'a' });
});

// A stream's reopen takes the same path, about once a token
// lifetime for every shown tab.
Deno.test("a stream's refresh cancels the 401 it replaces",
async () => {
    const session = recordingSession();
    const letGo: LetGo[] = [];
    const opened = openStream();
    const script = sequenced([
        heldUnauthorized(() => {
            letGo.push({
                requests: script.calls.length,
                tokens: [...session.tokens],
            });
        }),
        refreshGranted('fresh'),
        opened,
    ]);
    const stream = await createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )(session.client).GETStream(
        STREAM, 'dead', new AbortController().signal,
    );
    assert(stream.kind === 'open', stream.kind);
    try {
        assertEquals(letGo, [{ requests: 2, tokens: ['fresh'] }]);
        assertEquals(sent(script.calls), [
            ['GET', STREAM_PATH, 'Bearer dead'],
            ['POST', TOKEN_PATH, null],
            ['GET', STREAM_PATH, 'Bearer fresh'],
        ]);
        // The body let go is the 401's alone: the open one
        // is still the caller's.
        assertStrictEquals(stream.body, opened.body);
        assertStrictEquals(opened.bodyUsed, false);
    } finally {
        await stream.body.cancel();
    }
});

// A 2xx is a stream only with a body to hand its caller.
Deno.test('a 2xx stream answer without a body rejects', async () => {
    const facade = createHttpFacade('http://x', scripted(() =>
        new Response(null, { status: 204 })), TEST_GIT_SHA)(NO_SESSION);
    await assertRejects(
        () => facade.GETStream(
            STREAM, 't', new AbortController().signal,
        ),
        HttpMessageError,
        'a stream answer has no body',
    );
});

// A fetch that never answers and honours its signal as
// fetch does: the abort's reason rejects it, at once where
// the signal has aborted already. One handed no signal
// rejects by name.
const heldUntilAborted: typeof fetch = (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal === null || signal === undefined) {
            reject(new Error('the fetch was handed no signal'));
            return;
        }
        if (signal.aborted) {
            reject(signal.reason);
            return;
        }
        signal.addEventListener(
            'abort', () => reject(signal.reason), { once: true },
        );
    });

Deno.test('an aborted stream open rejects', async () => {
    const facade = createHttpFacade(
        'http://x', heldUntilAborted, TEST_GIT_SHA,
    )(NO_SESSION);
    const caller = new AbortController();
    const open = facade.GETStream(STREAM, 't', caller.signal);
    caller.abort();
    const failure = await assertRejects(() => open, DOMException);
    assertStrictEquals(failure.name, 'AbortError');
});

// A refused refresh is the session's end. A stream's is
// answered to its caller, which ends the session with the
// page's return target; the transport itself navigates only
// for an ordinary request.
Deno.test(
    'a refused refresh answers session-ended and navigates nowhere',
    async () => {
        const streaming = recordingSession();
        const answered = sequenced([unauthorized(), refreshRefused()]);
        const ended = await createHttpFacade(
            'http://x', answered.fetch, TEST_GIT_SHA,
        )(streaming.client).GETStream(
            STREAM, 'dead', new AbortController().signal,
        );
        assertStrictEquals(ended.kind, 'session-ended');
        // The message is the stream's own 401, read whole,
        // not the refresh's.
        assertStrictEquals(
            ended.message.query('status').toNumber(), 401,
        );
        assertStrictEquals(
            ended.message.query('body.error').toText(),
            'invalid_token',
        );
        assertEquals(sent(answered.calls), [
            ['GET', STREAM_PATH, 'Bearer dead'],
            ['POST', TOKEN_PATH, null],
        ]);
        assertEquals(streaming.navigations, []);
        assertEquals(streaming.tokens, []);

        // An ordinary GET's refused refresh navigates once,
        // as it did, and throws the 401 it was answered.
        const reading = recordingSession();
        const bounced = sequenced([unauthorized(), refreshRefused()]);
        const error = await assertRejects(
            () => createHttpFacade(
                'http://x', bounced.fetch, TEST_GIT_SHA,
            )(reading.client).GET('ideas/a', 'dead'),
            UnauthorizedError,
            'invalid_token',
        );
        assertStrictEquals(
            error.response.query('status').toNumber(), 401,
        );
        assertEquals(sent(bounced.calls), [
            ['GET', '/api/ideas/a', 'Bearer dead'],
            ['POST', TOKEN_PATH, null],
        ]);
        assertEquals(reading.navigations, ['auth']);
        assertEquals(reading.tokens, []);
    },
);

// Two organizations one identity belongs to.
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';

function scopedTo(organization: string): Promise<string> {
    return claimToken({
        organization,
        organizations: [STARK, WAYNE],
        roles: ['member:' + STARK, 'member:' + WAYNE],
        jti: 'scoped-' + organization,
    });
}

function exchangeRefused(): Response {
    return Response.json({ error: 'forbidden' }, { status: 403 });
}

// The single flight may answer a peer tab's token, scoped
// to the peer's organization, and the stream's organization
// is exchanged back from it. Where that exchange is refused,
// as for a member the organization has since removed, the
// refresh was taken and the session stands, so the stream's
// 401 is the answer: refused, not the session's end, with no
// token put and no navigation.
Deno.test('a stream whose exchange back is refused answers refused',
async () => {
    const dead = await scopedTo(STARK);
    const peer = await scopedTo(WAYNE);
    const session = recordingSession();
    const script = sequenced([unauthorized(), exchangeRefused()]);
    const stream = await createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )({
        ...session.client,
        runSingleFlightRefresh: () => Promise.resolve(peer),
    }).GETStream(STREAM, dead, new AbortController().signal);
    assertStrictEquals(stream.kind, 'refused');
    assertStrictEquals(stream.message.query('status').toNumber(), 401);
    assertEquals(sent(script.calls), [
        ['GET', STREAM_PATH, 'Bearer ' + dead],
        ['POST', TOKEN_PATH, 'Bearer ' + peer],
    ]);
    assertEquals(session.tokens, []);
    assertEquals(session.navigations, []);
});

// What an edge, or a database past its bound, answers the
// token endpoint: a fault, and no verdict on the grant.
function unavailable(): Response {
    return Response.json(
        { error: 'service unavailable' }, { status: 503 },
    );
}

// Only a refusal of the grant ends a session. A refresh
// that fails otherwise leaves the refresh cookie as good as
// it was: a stream's open rejects, which its keeper counts
// as a failed open, and an ordinary request throws. Neither
// navigates, and no token is put.
Deno.test('a refresh that fails ends no session', async () => {
    const streaming = recordingSession();
    const opened = sequenced([unauthorized(), unavailable()]);
    const failed = await assertRejects(
        () => createHttpFacade(
            'http://x', opened.fetch, TEST_GIT_SHA,
        )(streaming.client).GETStream(
            STREAM, 'dead', new AbortController().signal,
        ),
        RequestError,
    );
    assertStrictEquals(failed.status, 503);
    assertEquals(sent(opened.calls), [
        ['GET', STREAM_PATH, 'Bearer dead'],
        ['POST', TOKEN_PATH, null],
    ]);
    assertEquals(streaming.navigations, []);
    assertEquals(streaming.tokens, []);

    const reading = recordingSession();
    const read = sequenced([unauthorized(), unavailable()]);
    const thrown = await assertRejects(
        () => createHttpFacade(
            'http://x', read.fetch, TEST_GIT_SHA,
        )(reading.client).GET('ideas/a', 'dead'),
        RequestError,
    );
    assertStrictEquals(thrown.status, 503);
    assertEquals(sent(read.calls), [
        ['GET', '/api/ideas/a', 'Bearer dead'],
        ['POST', TOKEN_PATH, null],
    ]);
    assertEquals(reading.navigations, []);
    assertEquals(reading.tokens, []);
});

// The exchange into the dead token's organization fails, and
// the refresh's flat token is not put in its place: every
// later read of that organization would meet its fence.
Deno.test('an exchange that fails puts no flat token', async () => {
    const dead = await scopedTo(STARK);
    const session = recordingSession();
    const script = sequenced([
        unauthorized(), refreshGranted('flat'), unavailable(),
        Response.json({ id: 'a' }),
    ]);
    const thrown = await assertRejects(
        () => createHttpFacade(
            'http://x', script.fetch, TEST_GIT_SHA,
        )(session.client).GET('ideas/a', dead),
        RequestError,
    );
    assertStrictEquals(thrown.status, 503);
    assertEquals(sent(script.calls), [
        ['GET', '/api/ideas/a', 'Bearer ' + dead],
        ['POST', TOKEN_PATH, null],
        ['POST', TOKEN_PATH, 'Bearer flat'],
    ]);
    assertEquals(session.tokens, []);
    assertEquals(session.navigations, []);
});

// The exchange's refusal is the one answer that says the
// identity may no longer scope to that organization: the
// refresh was taken, so its flat token stands, as it did.
Deno.test('an exchange refused after a refresh puts the flat token',
async () => {
    const dead = await scopedTo(STARK);
    const session = recordingSession();
    const script = sequenced([
        unauthorized(), refreshGranted('flat'), exchangeRefused(),
        Response.json({ id: 'a' }),
    ]);
    const message = await createHttpFacade(
        'http://x', script.fetch, TEST_GIT_SHA,
    )(session.client).GET('ideas/a', dead);
    assertStrictEquals(message.query('status').toNumber(), 200);
    assertEquals(sent(script.calls), [
        ['GET', '/api/ideas/a', 'Bearer ' + dead],
        ['POST', TOKEN_PATH, null],
        ['POST', TOKEN_PATH, 'Bearer flat'],
        ['GET', '/api/ideas/a', 'Bearer flat'],
    ]);
    assertEquals(session.tokens, ['flat']);
    assertEquals(session.navigations, []);
});

// The exchange back from a peer's token fails: no verdict
// on the organization, so the stream's open rejects rather
// than answer refused, which would stop its keeper for the
// page.
Deno.test('a stream whose exchange back fails rejects', async () => {
    const dead = await scopedTo(STARK);
    const peer = await scopedTo(WAYNE);
    const session = recordingSession();
    const script = sequenced([unauthorized(), unavailable()]);
    const failed = await assertRejects(
        () => createHttpFacade(
            'http://x', script.fetch, TEST_GIT_SHA,
        )({
            ...session.client,
            runSingleFlightRefresh: () => Promise.resolve(peer),
        }).GETStream(STREAM, dead, new AbortController().signal),
        RequestError,
    );
    assertStrictEquals(failed.status, 503);
    assertEquals(sent(script.calls), [
        ['GET', STREAM_PATH, 'Bearer ' + dead],
        ['POST', TOKEN_PATH, 'Bearer ' + peer],
    ]);
    assertEquals(session.tokens, []);
    assertEquals(session.navigations, []);
});

// What a promise came to, its value or its rejection, so a
// test awaits it once it has done what it waits on.
function settled<T>(promise: Promise<T>): Promise<T | unknown> {
    return promise.then((value) => value, (error: unknown) => error);
}

const REFRESH_CHANNEL = 'fusion-angle:refresh';
const HEARD_ALL = 'heard-all';

// A refresh that fails hands nobody a null. A request of
// the same tab that joined the flight is handed the failure;
// a peer tab waiting on the refresh lock hears no broadcast
// from it, takes the lock once it is let go, and refreshes
// for itself.
Deno.test('a failed refresh hands a joined peer no null',
async () => {
    const tab = createRefreshMutex();
    const peer = createRefreshMutex();
    const refreshAnswer = Promise.withResolvers<Response>();
    const refreshPosted = Promise.withResolvers<void>();
    const transport = createHttpFacade(
        'http://x',
        (input) => {
            if (new URL(String(input)).pathname === TOKEN_PATH) {
                refreshPosted.resolve();
                return refreshAnswer.promise;
            }
            return Promise.resolve(unauthorized());
        },
        TEST_GIT_SHA,
    )({
        runSingleFlightRefresh: tab.runSingleFlightRefresh,
        putSessionToken: () => {},
        navigateToAuth: () => {},
    });
    const witness = new BroadcastChannel(REFRESH_CHANNEL);
    const marker = new BroadcastChannel(REFRESH_CHANNEL);
    const heard: unknown[] = [];
    const heardAll = Promise.withResolvers<void>();
    witness.onmessage = (event: MessageEvent) => {
        if (event.data === HEARD_ALL) {
            heardAll.resolve();
            return;
        }
        heard.push(event.data);
    };
    try {
        const reading = settled(transport.GET('ideas/a', 'dead'));
        // The tab holds the refresh lock from here until
        // its refresh is answered.
        await refreshPosted.promise;
        const joined = settled(tab.runSingleFlightRefresh(
            () => Promise.reject(
                new Error('a joiner refreshed for itself'),
            ),
        ));
        let peerRefreshes = 0;
        const peerFlight = peer.runSingleFlightRefresh(async () => {
            peerRefreshes += 1;
            return 'peer-own';
        });
        refreshAnswer.resolve(unavailable());
        const outcomes = [await reading, await joined];
        const peerAccess = await peerFlight;
        // One bus carries every channel's posts in the order
        // they were made: once the marker is heard, so is
        // every broadcast before it, and the peer's own is
        // the one there was.
        marker.postMessage(HEARD_ALL);
        await heardAll.promise;
        assertEquals(heard, [{ accessToken: 'peer-own' }]);
        for (const outcome of outcomes) {
            assert(outcome instanceof RequestError, String(outcome));
            assertStrictEquals(outcome.status, 503);
        }
        assertStrictEquals(peerAccess, 'peer-own');
        assertStrictEquals(peerRefreshes, 1);
    } finally {
        witness.close();
        marker.close();
        tab.deleteRefreshChannel();
        peer.deleteRefreshChannel();
    }
});
