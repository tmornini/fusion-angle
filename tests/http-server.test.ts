import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { join } from '@std/path';
import { FakeTime } from '@std/testing/time';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { mailOf, type Mail } from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    HTTP_ACCEPTED,
    HTTP_BAD_REQUEST,
    HTTP_INTERNAL_ERROR,
    HTTP_NOT_FOUND,
    HTTP_NOT_IMPLEMENTED,
    HTTP_OK,
    HTTP_PAYLOAD_TOO_LARGE,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';
import {
    AUTHENTICATION_BODY_MAX_BYTES,
    CONTENT_SECURITY_POLICY,
    HASHED_CACHE_CONTROL,
    MAIL_DRAIN_MS,
    NO_STORE,
    REQUEST_BODY_MAX_BYTES,
    listenHttp,
    type HttpListener,
    type RequestHandler,
} from '../server/http-server.ts';
import { AUTH_THROTTLE_LIMIT } from '../server/throttle.ts';
import type {
    ComponentState,
    RunningCommit,
} from '../shared/system-status.ts';
import {
    REQUEST_HEADERS,
    requestHeaderOf,
} from '../api/request-header-names.ts';
import { fetchDiscardingBody } from
    './fixtures/fetch-discarding-body.ts';
import { rawExchange, type RawAnswer } from
    './fixtures/raw-request.ts';
import { withPerformanceNow } from
    './fixtures/performance-now.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    TEST_COMMIT,
    TEST_GIT_SHA,
} from './fixtures/running-commit.ts';

// The Office of Time: RFC-3339 zulu at the fullest
// resolution the environment provides — six digits here.
const ZULU_6 =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const JSON_ASK = {
    headers: { 'content-type': 'application/json' },
};

const STATUS_SHA =
    '0123456789abcdef0123456789abcdef01234567';

// What a caller of a socket listener on 127.0.0.1 counts as.
const LOOPBACK = '127.0.0.1';

// /status's wait for an API expected to answer. Generous, so
// a loaded run never reads its answer as a timeout: the
// product's own wait is pinned where it is defined.
const ANSWER_WAIT_MS = 10_000;

// A silent API speaks at the backstop, so a wait that never
// expires fails its assertion rather than hanging the suite.
const RELEASE_BACKSTOP_MS = 10_000;

async function gzipBytes(
    text: string,
): Promise<Uint8Array> {
    const source = new Blob([text]).stream()
        .pipeThrough(
            new CompressionStream('gzip'),
        );
    return new Uint8Array(
        await new Response(source).arrayBuffer(),
    );
}

// Deno fetch decompresses gzip and injects Accept-Encoding
// gzip,br, so a pin of sidecar bytes has to speak HTTP/1.1.
function rawRequest(
    url: string,
    method: string,
    headers: Record<string, string>,
): Promise<RawAnswer> {
    const { origin, pathname } = new URL(url);
    return rawExchange(
        origin, method, pathname, headers, new Uint8Array(),
    );
}

// A mail of a listener's own, over a memory sender.
function recordingMail(): Mail {
    return mailOf(
        new MemoryMailSender(alwaysSent),
        MAIL_TEST_ORIGIN,
        Date.now,
    );
}

async function withServer(
    files: Record<string, string | Uint8Array>,
    handle: RequestHandler | undefined,
    run: (
        base: string,
        logs: Record<string, unknown>[],
    ) => Promise<void>,
    commit: RunningCommit,
    probe?: () => Promise<ComponentState>,
    apiStatusWaitMs?: number,
): Promise<void> {
    const root = await Deno.makeTempDir({
        prefix: 'fusion-http-',
    });
    const logs: Record<string, unknown>[] = [];
    let listener: HttpListener | undefined;
    try {
        for (const [rel, body] of Object.entries(files)) {
            const path = join(root, rel);
            await Deno.mkdir(join(path, '..'), {
                recursive: true,
            });
            if (body instanceof Uint8Array) {
                await Deno.writeFile(path, body);
            } else {
                await Deno.writeTextFile(path, body);
            }
        }
        const adapter = memoryDbAdapter();
        if (probe !== undefined) adapter.probe = probe;
        const options = {
            adapter,
            staticRoot: root,
            port: 0,
            host: '127.0.0.1',
            log: (line: Record<string, unknown>) => {
                logs.push(line);
            },
            ...(handle !== undefined ? { handle } : {}),
            clientAddress: 'socket' as const,
            commit,
            mail: recordingMail(),
            apiStatusWaitMs: apiStatusWaitMs ?? ANSWER_WAIT_MS,
        };
        listener = await listenHttp(options);
        await run(
            'http://127.0.0.1:' + String(listener.port),
            logs,
        );
    } finally {
        if (listener !== undefined) await listener.close();
        await Deno.remove(root, { recursive: true });
    }
}

Deno.test('body over 1 MiB is 413 and is not parsed',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('parsed', { status: 200 });
    };
    await withServer({}, handle, async (base, logs) => {
        const res = await fetch(base + '/ideas', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
            },
            body: 'x'.repeat(REQUEST_BODY_MAX_BYTES + 1),
        });
        assertStrictEquals(res.status, HTTP_PAYLOAD_TOO_LARGE);
        assertStrictEquals(
            res.headers.get('cache-control'),
            NO_STORE,
        );
        const body = await res.json() as {
            error: string;
        };
        assertStrictEquals(body.error, 'payload too large');
        assertStrictEquals(handled, 0);
        assertStrictEquals(
            res.headers.get('request-id'), null,
        );
        const last = logs[logs.length - 1];
        assert(last !== undefined);
        assertStrictEquals(last['requestId'], undefined);
        assertStrictEquals(
            last['operationId'], undefined,
        );
    }, TEST_COMMIT);
});

Deno.test('an authentication body over 4 KiB is 413 and is not'
    + ' parsed', async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('parsed', { status: 200 });
    };
    const streamed = (size: number): ReadableStream<Uint8Array> =>
        new ReadableStream({
            start(controller) {
                controller.enqueue(
                    new TextEncoder().encode('x'.repeat(size)),
                );
                controller.close();
            },
        });
    const send = (path: string, base: string, size: number) =>
        fetchDiscardingBody(base + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: 'x'.repeat(size),
        });
    const sendStreamed = (
        path: string,
        base: string,
        size: number,
    ) => fetchDiscardingBody(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: streamed(size),
        duplex: 'half',
    } as RequestInit);
    // A server for each, so the sign-in throttle's five a
    // minute never answers in place of the body's cap.
    for (const path of [
        '/api/authentication/token',
        '/api/authentication/authorize',
        '/api/authentication/password-tickets/',
        '/api/authentication/sign-ups/',
    ]) {
        await withServer({}, handle, async (base) => {
            for (const way of [send, sendStreamed]) {
                handled = 0;
                const at = await way(
                    path, base, AUTHENTICATION_BODY_MAX_BYTES,
                );
                assertStrictEquals(at.status, HTTP_OK, path);
                assertStrictEquals(handled, 1, path);
                handled = 0;
                const over = await way(
                    path, base, AUTHENTICATION_BODY_MAX_BYTES + 1,
                );
                assertStrictEquals(
                    over.status, HTTP_PAYLOAD_TOO_LARGE, path,
                );
                assertStrictEquals(handled, 0, path);
            }
        }, TEST_COMMIT);
    }
    await withServer({}, handle, async (base) => {
        handled = 0;
        const ideas = await send(
            '/api/ideas', base, AUTHENTICATION_BODY_MAX_BYTES + 1,
        );
        assertStrictEquals(ideas.status, HTTP_OK);
        assertStrictEquals(handled, 1);
    }, TEST_COMMIT);
});

// A megabyte, which is under REQUEST_BODY_MAX_BYTES.
const PADDING_BYTES = 1_000_000;

// A forgot-password POST with a megabyte of padding to `path`,
// for the address of an account, a seated person, which
// forgot password mails: the status it answers, and the pairs
// it stored, counted once the listener has closed, which waits
// for the mail work whose write is the one that would land.
async function paddedForgot(
    path: string,
): Promise<{ status: number; stored: number }> {
    const adapter = memoryDbAdapter();
    await adapter.postSchemaCreation();
    const address = 'ann@example.com';
    const ann = generateIdentifier();
    await seedPersonIdentity(adapter, ann, {
        name: 'Ann', email: address, phone: '555-0100', bio: '',
    });
    await seedSeat(adapter, generateIdentifier(), ann, 'member');
    const root = await Deno.makeTempDir({ prefix: 'fusion-http-' });
    const listener = await listenHttp({
        adapter,
        staticRoot: root,
        port: 0,
        host: '127.0.0.1',
        log: () => {},
        clientAddress: 'socket',
        commit: TEST_COMMIT,
        mail: recordingMail(),
    });
    try {
        const before = (await ownerPairsOf(adapter)).length;
        const res = await fetchDiscardingBody(
            'http://127.0.0.1:' + String(listener.port) + path,
            {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'operation-id': generateIdentifier(),
                },
                body: JSON.stringify({ email: address })
                    + ' '.repeat(PADDING_BYTES),
            },
        );
        await listener.close();
        return {
            status: res.status,
            stored: (await ownerPairsOf(adapter)).length - before,
        };
    } finally {
        await listener.close();
        await Deno.remove(root, { recursive: true });
    }
}

Deno.test('a padded forgotten password stores nothing',
async () => {
    const { status, stored } = await paddedForgot(
        '/api/authentication/password-tickets/',
    );
    assertStrictEquals(status, HTTP_PAYLOAD_TOO_LARGE);
    assertStrictEquals(stored, 0);
});

Deno.test('a padded forgotten password stores nothing at a path'
    + ' that begins with a second slash', async () => {
    for (const path of [
        '/api//x/authentication/password-tickets/',
        '/api//127.0.0.1/authentication/password-tickets/',
        '/api/\\x/authentication/password-tickets/',
    ]) {
        const { status, stored } = await paddedForgot(path);
        assert(status !== HTTP_ACCEPTED, path);
        assertStrictEquals(stored, 0, path);
    }
});

Deno.test('the handler\'s URL keeps the listener\'s host and the'
    + ' query, whatever the path begins with', async () => {
    const seen: string[] = [];
    const handle: RequestHandler = async (_adapter, request) => {
        seen.push(request.url);
        return new Response('ok', { status: 200 });
    };
    await withServer({}, handle, async (base) => {
        for (const path of [
            '/api/ideas?a=1&b=2',
            '/api//x/ideas?a=1',
            '/api//127.0.0.1/ideas?a=1',
        ]) {
            await fetchDiscardingBody(base + path);
        }
        assertEquals(seen, [
            base + '/ideas?a=1&b=2',
            base + '//x/ideas?a=1',
            base + '//127.0.0.1/ideas?a=1',
        ]);
    }, TEST_COMMIT);
});

Deno.test(
    'the request log keeps sub-millisecond latency',
    async () => {
        let nowMs = 2.286459;
        const handle: RequestHandler = async () => {
            nowMs = 2.381417;
            return new Response('handled', { status: 200 });
        };
        await withPerformanceNow(() => nowMs, () =>
            withServer({}, handle, async (base, logs) => {
                const res = await fetch(base + '/api/ideas');
                assertStrictEquals(await res.text(), 'handled');
                const last = logs[logs.length - 1];
                assert(last !== undefined);
                assertStrictEquals(last['latencyMs'], 0.095);
            }, TEST_COMMIT),
        );
    },
);

Deno.test(
    'the request log stamps RFC-3339 zulu microseconds',
    async () => {
        await withServer({}, undefined, async (base, logs) => {
            const res = await fetchDiscardingBody(
                base + '/missing.html',
            );
            assertStrictEquals(res.status, HTTP_NOT_FOUND);
            const last = logs[logs.length - 1];
            assert(last !== undefined);
            assertMatch(String(last['at']), ZULU_6);
        }, TEST_COMMIT);
    },
);

Deno.test('the request log line names the build', async () => {
    await withServer({}, undefined, async (base, logs) => {
        const res = await fetch(base + '/status', JSON_ASK);
        await res.body?.cancel();
        const line = logs.find((fields) => fields['path'] === '/status');
        assert(line !== undefined);
        assertStrictEquals(line['gitSha'], TEST_GIT_SHA);
    }, TEST_COMMIT);
});

Deno.test('HTML is no-store and hashed assets are immutable',
async () => {
    await withServer({
        'landing/index.html': '<p>hi</p>',
        'assets/app.js': 'console.log(1)',
        'assets/app.deadbeef.js': 'ok',
    }, undefined, async (base) => {
        const page = await fetch(
            base + '/landing/index.html',
        );
        assertStrictEquals(page.status, 200);
        assertStrictEquals(
            page.headers.get('cache-control'),
            NO_STORE,
        );
        assertStrictEquals(await page.text(), '<p>hi</p>');

        const app = await fetchDiscardingBody(base + '/assets/app.js');
        assertStrictEquals(app.status, 200);
        assertStrictEquals(
            app.headers.get('cache-control'),
            NO_STORE,
        );

        const hashed = await fetchDiscardingBody(
            base + '/assets/app.deadbeef.js',
        );
        assertStrictEquals(hashed.status, 200);
        assertStrictEquals(
            hashed.headers.get('cache-control'),
            HASHED_CACHE_CONTROL,
        );
    }, TEST_COMMIT);
});

Deno.test('HTML carries the Content-Security-Policy header',
async () => {
    await withServer({
        'landing/index.html': '<p>hi</p>',
        'assets/app.js': 'console.log(1)',
    }, undefined, async (base) => {
        const page = await fetchDiscardingBody(
            base + '/landing/index.html',
        );
        assertStrictEquals(page.status, 200);
        assertStrictEquals(
            page.headers.get('content-security-policy'),
            "default-src 'self'; script-src 'self';"
            + " style-src 'self';"
            + " style-src-attr 'unsafe-inline';"
            + " font-src 'self'; img-src 'self' data:;"
            + " frame-ancestors 'none'; base-uri 'self';"
            + " form-action 'self'",
        );
        assertStrictEquals(
            page.headers.get('content-security-policy'),
            CONTENT_SECURITY_POLICY,
        );

        const head = await fetchDiscardingBody(
            base + '/landing/index.html',
            { method: 'HEAD' },
        );
        assertStrictEquals(head.status, 200);
        assertStrictEquals(
            head.headers.get('content-security-policy'),
            CONTENT_SECURITY_POLICY,
        );

        const app = await fetchDiscardingBody(base + '/assets/app.js');
        assertStrictEquals(app.status, 200);
        assertStrictEquals(
            app.headers.get('content-security-policy'),
            null,
        );

        const miss = await fetchDiscardingBody(base + '/assets/no.js');
        assertStrictEquals(miss.status, 404);
        assertStrictEquals(
            miss.headers.get('content-security-policy'),
            null,
        );
    }, TEST_COMMIT);
});

Deno.test('missing static file is 404', async () => {
    await withServer({}, undefined, async (base) => {
        const res = await fetchDiscardingBody(base + '/assets/no.js');
        assertStrictEquals(res.status, HTTP_NOT_FOUND);
    }, TEST_COMMIT);
});

Deno.test('API path without a token is 401 before 404',
async () => {
    await withServer({}, undefined, async (base, logs) => {
        const operationId = generateIdentifier();
        const res = await fetchDiscardingBody(
            base
            + '/api/organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas?secret=1',
            {
                headers: {
                    'operation-id': operationId,
                },
            },
        );
        assertStrictEquals(res.status, HTTP_UNAUTHORIZED);
        const requestId = res.headers.get('request-id');
        const last = logs[logs.length - 1];
        assert(last !== undefined);
        assertStrictEquals(
            last['path'],
            '/api/organizations/AjdvjuECVZEgZoFajaIEkg/ideas',
        );
        assertStrictEquals(last['method'], 'GET');
        assertStrictEquals(last['status'], HTTP_UNAUTHORIZED);
        assertStrictEquals(typeof last['at'], 'string');
        assertMatch(
            String(last['at']),
            /^\d{4}-\d{2}-\d{2}T/,
        );
        assertStrictEquals(typeof requestId, 'string');
        assertStrictEquals(last['operationId'], operationId);
        assertStrictEquals(last['requestId'], requestId);
    }, TEST_COMMIT);
});

Deno.test('no web-app HTML carries a CSP meta; the server does',
() => {
    const files: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of Deno.readDirSync(dir)) {
            const path = join(dir, entry.name);
            if (entry.isDirectory) {
                walk(path);
            } else if (entry.name.endsWith('.html')) {
                files.push(path);
            }
        }
    };
    walk('web-app');
    assert(files.length >= 29);
    for (const path of files) {
        assertNotMatch(
            Deno.readTextFileSync(path),
            /Content-Security-Policy/,
            path + ' carries a CSP meta',
        );
    }
    assertMatch(
        Deno.readTextFileSync('server/http-server.ts'),
        /Content-Security-Policy/,
    );
});

Deno.test(
    'gzip sidecar is served when accepted',
    async () => {
        const body = 'console.log(1)';
        const gz = await gzipBytes(body);
        await withServer({
            'assets/app.deadbeef.js': body,
            'assets/app.deadbeef.js.gz': gz,
        }, undefined, async (base) => {
            const res = await rawRequest(
                base + '/assets/app.deadbeef.js',
                'GET',
                { 'Accept-Encoding': 'gzip' },
            );
            assertStrictEquals(res.status, 200);
            assertStrictEquals(
                res.header('content-encoding'),
                'gzip',
            );
            assertStrictEquals(
                res.header('vary'),
                'Accept-Encoding',
            );
            assertStrictEquals(
                res.header('cache-control'),
                HASHED_CACHE_CONTROL,
            );
            assertStrictEquals(
                res.header('content-type')
                    ?.startsWith(
                        'text/javascript',
                    )
                    || res.header(
                        'content-type',
                    )?.includes('javascript'),
                true,
            );
            assertStrictEquals(
                res.header('content-length'),
                String(gz.length),
            );
            assertEquals([...res.body], [...gz]);
        }, TEST_COMMIT);
    },
);

Deno.test(
    'identity body when gzip is not accepted',
    async () => {
        const body = 'console.log(1)';
        const gz = await gzipBytes(body);
        await withServer({
            'assets/app.deadbeef.js': body,
            'assets/app.deadbeef.js.gz': gz,
        }, undefined, async (base) => {
            const res = await fetch(
                base + '/assets/app.deadbeef.js',
                {
                    headers: {
                        'Accept-Encoding': 'identity',
                    },
                },
            );
            assertStrictEquals(res.status, 200);
            assertStrictEquals(
                res.headers.get('content-encoding'),
                null,
            );
            assertStrictEquals(
                res.headers.get('vary'),
                'Accept-Encoding',
            );
            assertStrictEquals(
                await res.text(), body,
            );
        }, TEST_COMMIT);
    },
);

Deno.test(
    'HEAD reports the gzip Content-Length',
    async () => {
        const body = 'console.log(1)';
        const gz = await gzipBytes(body);
        await withServer({
            'assets/app.deadbeef.js': body,
            'assets/app.deadbeef.js.gz': gz,
        }, undefined, async (base) => {
            const res = await fetch(
                base + '/assets/app.deadbeef.js',
                {
                    method: 'HEAD',
                    headers: {
                        'Accept-Encoding': 'gzip',
                    },
                },
            );
            assertStrictEquals(res.status, 200);
            assertStrictEquals(
                res.headers.get('content-encoding'),
                'gzip',
            );
            assertStrictEquals(
                res.headers.get('content-length'),
                String(gz.length),
            );
            assertStrictEquals(
                await res.text(), '',
            );
        }, TEST_COMMIT);
    },
);

Deno.test(
    'gzip;q=0 does not accept the sidecar',
    async () => {
        const body = 'console.log(1)';
        const gz = await gzipBytes(body);
        await withServer({
            'assets/app.deadbeef.js': body,
            'assets/app.deadbeef.js.gz': gz,
        }, undefined, async (base) => {
            const res = await fetch(
                base + '/assets/app.deadbeef.js',
                {
                    headers: {
                        'Accept-Encoding': 'gzip;q=0',
                    },
                },
            );
            assertStrictEquals(res.status, 200);
            assertStrictEquals(
                res.headers.get('content-encoding'),
                null,
            );
            assertStrictEquals(
                await res.text(), body,
            );
        }, TEST_COMMIT);
    },
);

Deno.test(
    'request path ending in .gz is 404',
    async () => {
        const body = 'console.log(1)';
        const gz = await gzipBytes(body);
        await withServer({
            'assets/app.deadbeef.js': body,
            'assets/app.deadbeef.js.gz': gz,
        }, undefined, async (base) => {
            const res = await fetchDiscardingBody(
                base + '/assets/app.deadbeef.js.gz',
            );
            assertStrictEquals(res.status, HTTP_NOT_FOUND);
        }, TEST_COMMIT);
    },
);

const PAGE = '<!doctype html><html><head><title>x</title>'
    + '</head><body><p>page</p></body></html>';

const BUILT_PAGE = '<!doctype html><html><head><title>x</title>'
    + '<meta name="fa-git-sha" content="' + TEST_GIT_SHA + '">'
    + '</head><body><p>page</p></body></html>';

async function gunzipText(bytes: Uint8Array): Promise<string> {
    const source = new Blob([new Uint8Array(bytes)]).stream()
        .pipeThrough(
            new DecompressionStream('gzip'),
        );
    return await new Response(source).text();
}

function decoded(bytes: Uint8Array): string {
    return new TextDecoder().decode(bytes);
}

Deno.test('a served page names the build', async () => {
    await withServer({
        'x/index.html': PAGE,
    }, undefined, async (base) => {
        const res = await rawRequest(base + '/x/', 'GET', {});
        assertStrictEquals(res.status, HTTP_OK);
        assertStrictEquals(decoded(res.body), BUILT_PAGE);
        assertStrictEquals(
            decoded(res.body).split('name="fa-git-sha"').length,
            2,
        );
        assertStrictEquals(
            res.header('content-length'),
            String(res.body.byteLength),
        );
        assertStrictEquals(res.header('content-encoding'), null);
        assertStrictEquals(res.header('vary'), 'Accept-Encoding');
        assertStrictEquals(res.header('cache-control'), NO_STORE);
        assertStrictEquals(
            res.header('content-security-policy'),
            CONTENT_SECURITY_POLICY,
        );
    }, TEST_COMMIT);
});

Deno.test('a gzip page names the build', async () => {
    await withServer({
        'x/index.html': PAGE,
    }, undefined, async (base) => {
        const res = await rawRequest(
            base + '/x/', 'GET', { 'Accept-Encoding': 'gzip' },
        );
        assertStrictEquals(res.status, HTTP_OK);
        assertStrictEquals(res.header('content-encoding'), 'gzip');
        assertStringIncludes(
            res.header('vary') ?? '', 'Accept-Encoding',
        );
        assertStrictEquals(
            res.header('content-length'),
            String(res.body.byteLength),
        );
        assertStrictEquals(await gunzipText(res.body), BUILT_PAGE);
        assertStrictEquals(res.header('cache-control'), NO_STORE);
    }, TEST_COMMIT);
});

Deno.test('HEAD of a page sends its built length', async () => {
    await withServer({
        'x/index.html': PAGE,
    }, undefined, async (base) => {
        for (const [headers, encoding] of [
            [{}, null],
            [{ 'Accept-Encoding': 'gzip' }, 'gzip'],
        ] as const) {
            const got = await rawRequest(
                base + '/x/', 'GET', headers,
            );
            const head = await rawRequest(
                base + '/x/', 'HEAD', headers,
            );
            assertStrictEquals(head.status, HTTP_OK);
            assertStrictEquals(
                head.header('content-encoding'), encoding,
            );
            assertStrictEquals(
                got.header('content-encoding'), encoding,
            );
            assertStrictEquals(
                head.header('content-length'),
                String(got.body.byteLength),
            );
            assertStrictEquals(head.body.byteLength, 0);
        }
    }, TEST_COMMIT);
});

Deno.test('the not-found page names the build', async () => {
    await withServer({
        'not-found/index.html': PAGE,
    }, undefined, async (base) => {
        const res = await rawRequest(
            base + '/oPmOpJCSqfhhTFTjvPkLpw',
            'GET',
            { 'Sec-Fetch-Mode': 'navigate' },
        );
        assertStrictEquals(decoded(res.body), BUILT_PAGE);
        assertStrictEquals(
            res.header('content-length'),
            String(res.body.byteLength),
        );
    }, TEST_COMMIT);
});

Deno.test('a page with no head is served byte for byte',
async () => {
    const page = new Uint8Array([
        0xef, 0xbb, 0xbf,
        ...new TextEncoder().encode('<p>no head</p>'),
    ]);
    await withServer({
        'x/index.html': page,
    }, undefined, async (base) => {
        const res = await rawRequest(base + '/x/', 'GET', {});
        assertEquals([...res.body], [...page]);
    }, TEST_COMMIT);
});

Deno.test('an asset is served byte for byte', async () => {
    const body = 'console.log("</head>")';
    const gz = await gzipBytes(body);
    await withServer({
        'assets/app.deadbeef.js': body,
        'assets/app.deadbeef.js.gz': gz,
    }, undefined, async (base) => {
        const plain = await rawRequest(
            base + '/assets/app.deadbeef.js', 'GET', {},
        );
        assertStrictEquals(decoded(plain.body), body);
        const zipped = await rawRequest(
            base + '/assets/app.deadbeef.js',
            'GET',
            { 'Accept-Encoding': 'gzip' },
        );
        assertEquals([...zipped.body], [...gz]);
    }, TEST_COMMIT);
});

Deno.test('GET /status returns the given git sha',
async () => {
    const sha =
        '0123456789abcdef0123456789abcdef01234567';
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(res.status, HTTP_OK);
        assertStrictEquals(
            res.headers.get('cache-control'),
            NO_STORE,
        );
        assertStrictEquals(
            res.headers.get('content-type'),
            'application/json; charset=utf-8',
        );
        assertStrictEquals(
            res.headers.get('vary'),
            'Accept, Content-Type',
        );
        assertEquals(
            await res.json(),
            {
                'git-sha': sha,
                up: true,
                components: { api: 'up' },
                'counted-as': LOOPBACK,
            },
        );
        assertStrictEquals(
            res.headers.get('request-id'), null,
        );
    }, { sha });
});

Deno.test('GET /status names a build with no log by its sha alone',
async () => {
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(res.status, HTTP_OK);
        const document = await res.json();
        assertStrictEquals(document['git-sha'], TEST_GIT_SHA);
        assertEquals('git-subject' in document, false);
    }, TEST_COMMIT);
});

// The type is the covenant: no listener is built without
// the running commit. The closure is checked, never called.
Deno.test('listenHttp requires the running commit', () => {
    // @ts-expect-error commit is required
    const unnamed = (): Promise<HttpListener> => listenHttp({
        adapter: memoryDbAdapter(),
        staticRoot: '.',
        port: 0,
        mail: recordingMail(),
    });
    void unnamed;
});

// The same covenant for the mail: a listener built without
// one could only answer its mail doors 500.
Deno.test('listenHttp requires the mail', () => {
    // @ts-expect-error mail is required
    const mute = (): Promise<HttpListener> => listenHttp({
        adapter: memoryDbAdapter(),
        staticRoot: '.',
        port: 0,
        commit: TEST_COMMIT,
    });
    void mute;
});

Deno.test('GET /status asks the API over HTTP',
async () => {
    const seen: (string | null)[][] = [];
    const handle: RequestHandler = async (_adapter, request) => {
        seen.push([
            request.method,
            new URL(request.url).pathname,
            requestHeaderOf(
                request.headers, REQUEST_HEADERS.accept,
            ),
        ]);
        return Response.json({ up: true });
    };
    await withServer({}, handle, async (base) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(res.status, HTTP_OK);
        assertEquals(await res.json(), {
            'git-sha': STATUS_SHA,
            up: true,
            components: { api: 'up' },
            'counted-as': LOOPBACK,
        });
    }, { sha: STATUS_SHA });
    assertEquals(seen, [['GET', '/status', 'application/json']]);
});

Deno.test('GET /status names the commit time and history',
async () => {
    const expected: RunningCommit = {
        sha: TEST_GIT_SHA,
        subject: 'Pin the status commit',
        committedAt: '2025-11-20T00:00:00.000Z',
        history: [
            {
                sha: 'fedcba9876543210fedcba9876543210fedcba98',
                subject: 'Merge the history',
                committedAt: '2025-11-19T00:00:00.000Z',
            },
            {
                sha: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd',
                committedAt: '2025-11-18T00:00:00.000Z',
            },
        ],
    };
    // An age is read at the request's own clock: each is
    // checked for its shape, and set aside.
    const unaged = (
        { 'git-age': age, ...rest }: Record<string, unknown>,
    ): Record<string, unknown> => {
        assertMatch(String(age), /^(now|\d+ [a-z]+)$/);
        return rest;
    };
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(res.status, HTTP_OK);
        const document = await res.json();
        const history: Record<string, unknown>[] =
            document['git-history'];
        assertEquals(unaged(document), {
            'git-sha': expected.sha,
            'git-subject': expected.subject,
            'git-committed-at': expected.committedAt,
            up: true,
            components: { api: 'up' },
            'git-history': history,
            'counted-as': LOOPBACK,
        });
        assertEquals(
            history.map(unaged),
            expected.history?.map((entry) => ({
                'git-sha': entry.sha,
                ...(entry.subject !== undefined
                    ? { 'git-subject': entry.subject }
                    : {}),
                'git-committed-at': entry.committedAt,
            })),
        );
    }, expected);
});

Deno.test('GET /status names the commit by its subject',
async () => {
    const subject = `<b>"it's" \\ \${x} é`;
    await withServer({}, undefined, async (base) => {
        for (
            const [path, keys] of [
                ['/status', ['counted-as']],
                ['/api/status', []],
            ] as const
        ) {
            const res = await fetch(base + path, JSON_ASK);
            assertStrictEquals(res.status, HTTP_OK);
            const document = await res.json();
            assertStrictEquals(
                document['git-subject'], subject,
            );
            assertEquals(
                Object.keys(document),
                ['git-sha', 'git-subject', 'up', 'components', ...keys],
            );
        }
        const page = await fetch(base + '/status');
        assertStringIncludes(
            await page.text(),
            '<p class="git-subject text-base">'
            + '&lt;b&gt;&quot;it\'s&quot; \\ ${x} é</p>',
        );
    }, { sha: STATUS_SHA, subject });
});

Deno.test('GET /status is 503 when postgres is down',
async () => {
    const sha =
        '0123456789abcdef0123456789abcdef01234567';
    await withServer({}, undefined, async (base, logs) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(
            res.status, HTTP_SERVICE_UNAVAILABLE,
        );
        assertStrictEquals(
            res.headers.get('cache-control'),
            NO_STORE,
        );
        assertEquals(await res.json(), {
            'git-sha': sha,
            up: false,
            components: { api: 'down' },
            'counted-as': LOOPBACK,
        });
        assertEquals(
            logs.map((line) => [
                line['path'],
                line['status'],
                line['level'],
                line['operationId'],
            ]),
            [
                ['/api/status', 503, 'error', undefined],
                ['/status', 503, 'error', undefined],
            ],
        );
    }, { sha }, async () => 'down');
});

Deno.test('GET /status is a timeout when the API is silent',
async () => {
    const { promise: released, resolve: release } =
        Promise.withResolvers<void>();
    const handle: RequestHandler = async () => {
        await released;
        return Response.json({ up: true });
    };
    await withServer({}, handle, async (base) => {
        const backstop = setTimeout(
            release, RELEASE_BACKSTOP_MS,
        );
        try {
            const res = await fetch(
                base + '/status', JSON_ASK,
            );
            assertStrictEquals(
                res.status, HTTP_SERVICE_UNAVAILABLE,
            );
            assertEquals(await res.json(), {
                'git-sha': STATUS_SHA,
                up: false,
                components: { api: 'timeout' },
                'counted-as': LOOPBACK,
            });
            const page = await fetch(base + '/status');
            const html = await page.text();
            assertHtmlStatus(
                page, html, HTTP_SERVICE_UNAVAILABLE,
            );
            assertStringIncludes(
                html,
                '<span class="pill" data-tone="error">'
                + 'API timeout</span>',
            );
        } finally {
            clearTimeout(backstop);
            release();
        }
    }, { sha: STATUS_SHA }, undefined, 20);
});

Deno.test('GET /status is outside the auth throttle',
async () => {
    const sha =
        '0123456789abcdef0123456789abcdef01234567';
    await withServer({}, undefined, async (base) => {
        for (let n = 0; n < 6; n += 1) {
            const res = await fetch(base + '/status', JSON_ASK);
            assertStrictEquals(res.status, HTTP_OK);
            await res.text();
        }
    }, { sha });
});

// FA_CLIENT_ADDRESS's release check: /status names the
// network the edge's header counts the caller under, from the
// one reading the throttle takes, and counts nothing, so it
// may be asked any number of times.
const STATUS_ASKS = 50;
const SIGN_INS = 5;

Deno.test('/status names the caller\'s own network', async () => {
    const root = await Deno.makeTempDir({ prefix: 'fusion-http-' });
    const listener = await listenHttp({
        adapter: memoryDbAdapter(),
        staticRoot: root,
        port: 0,
        host: '127.0.0.1',
        handle: async () => Response.json({ up: true }),
        log: () => {},
        apiStatusWaitMs: ANSWER_WAIT_MS,
        clientAddress: 'header',
        commit: TEST_COMMIT,
        mail: recordingMail(),
    });
    const base = 'http://127.0.0.1:' + String(listener.port);
    const countedAs = async (
        headers: Record<string, string>,
    ): Promise<unknown> => {
        const res = await fetch(base + '/status', {
            headers: { ...headers, accept: 'application/json' },
        });
        assertStrictEquals(res.status, HTTP_OK);
        return (await res.json())['counted-as'];
    };
    const signIn = async (): Promise<number> => {
        const res = await fetchDiscardingBody(
            base + '/api/authentication/authorize',
            {
                method: 'POST',
                headers: { 'cf-connecting-ip': '203.0.113.7' },
            },
        );
        return res.status;
    };
    try {
        assertStrictEquals(
            await countedAs({ 'cf-connecting-ip': '2001:db8:1:2::9' }),
            '2001:db8:1:2::/64',
        );
        assertStrictEquals(
            await countedAs({ 'x-forwarded-for': '203.0.113.9' }),
            'unnamed',
        );
        for (let ask = 0; ask < STATUS_ASKS; ask += 1) {
            assertStrictEquals(
                await countedAs({ 'cf-connecting-ip': '203.0.113.7' }),
                '203.0.113.7',
            );
        }
        const statuses: number[] = [];
        for (let n = 0; n <= SIGN_INS; n += 1) {
            statuses.push(await signIn());
        }
        assertEquals(statuses, [
            ...Array.from({ length: SIGN_INS }, () => HTTP_OK),
            HTTP_TOO_MANY_REQUESTS,
        ]);
    } finally {
        await listener.close();
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('POST /status is not the status document',
async () => {
    let probes = 0;
    await withServer({}, undefined, async (base) => {
        const res = await fetchDiscardingBody(
            base + '/status',
            { method: 'POST' },
        );
        assertStrictEquals(res.status, HTTP_NOT_FOUND);
        assertStrictEquals(probes, 0);
    }, TEST_COMMIT, async () => {
        probes += 1;
        return 'up';
    });
});

function assertHtmlStatus(
    res: Response,
    html: string,
    status: number,
): void {
    assertStrictEquals(res.status, status);
    assertStrictEquals(
        res.headers.get('content-type'),
        'text/html; charset=utf-8',
    );
    assertStrictEquals(
        res.headers.get('cache-control'),
        NO_STORE,
    );
    assertStrictEquals(
        res.headers.get('vary'),
        'Accept, Content-Type',
    );
    assertStrictEquals(
        res.headers.get('content-security-policy'),
        CONTENT_SECURITY_POLICY,
    );
    assertNotMatch(html, /style=/);
}

Deno.test('GET /status is a page for a browser',
async () => {
    const manifest = JSON.stringify({
        'styles.css':
            'styles.0123abcd0123abcd.css',
        'favicon.svg':
            'favicon.0123abcd0123abcd.svg',
    });
    await withServer({
        'asset-manifest.json': manifest,
    }, undefined, async (base) => {
        const res = await fetch(base + '/status');
        const html = await res.text();
        assertHtmlStatus(res, html, HTTP_OK);
        assertStringIncludes(html, STATUS_SHA);
        assertStringIncludes(
            html, 'class="git-sha font-mono text-foreground"',
        );
        assertEquals(html.includes('break-all'), false);
        assertStringIncludes(
            html,
            'status-card max-w-md p-8 text-center"\n'
            + ' data-tone="success">',
        );
        assertStringIncludes(html, '>UP</p>');
        assertNotMatch(html, /class="pill"/);
        const nameAt = html.indexOf('class="status-name"');
        const upAt = html.indexOf('>UP</p>');
        assertEquals(nameAt >= 0 && nameAt < upAt, true);
        assertStringIncludes(
            html,
            'href="/assets/'
            + 'styles.0123abcd0123abcd.css"',
        );
        assertStringIncludes(
            html,
            'href="/assets/'
            + 'favicon.0123abcd0123abcd.svg"',
        );
        const browser = await fetch(
            base + '/status',
            {
                headers: {
                    accept: 'text/html,'
                        + 'application/xhtml+xml,'
                        + 'application/xml;q=0.9,'
                        + '*/*;q=0.8',
                },
            },
        );
        const page = await browser.text();
        assertHtmlStatus(browser, page, HTTP_OK);
        assertStringIncludes(page, '>UP</p>');
        assertNotMatch(page, /class="pill"/);
        assertNotMatch(page, /<script/);
    }, { sha: STATUS_SHA });
});

Deno.test(
    'GET /status returns JSON for Content-Type',
    async () => {
        await withServer({}, undefined, async (base) => {
            const res = await fetch(base + '/status', {
                headers: {
                    'content-type':
                        'application/json; charset=utf-8',
                    accept: 'text/html',
                },
            });
            assertStrictEquals(res.status, HTTP_OK);
            assertStrictEquals(
                res.headers.get('content-type'),
                'application/json; charset=utf-8',
            );
            assertEquals(await res.json(), {
                'git-sha': STATUS_SHA,
                up: true,
                components: { api: 'up' },
                'counted-as': LOOPBACK,
            });
        }, { sha: STATUS_SHA });
    },
);

Deno.test('GET /status returns JSON for Accept',
async () => {
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status', {
            headers: { accept: 'application/json' },
        });
        assertStrictEquals(res.status, HTTP_OK);
        assertEquals(await res.json(), {
            'git-sha': STATUS_SHA,
            up: true,
            components: { api: 'up' },
            'counted-as': LOOPBACK,
        });
    }, { sha: STATUS_SHA });
});

Deno.test(
    'GET /status stays HTML when HTML ranks higher',
    async () => {
        await withServer({}, undefined, async (base) => {
            const res = await fetch(base + '/status', {
                headers: {
                    accept: 'text/html,'
                        + ' application/json;q=0.8',
                },
            });
            const html = await res.text();
            assertHtmlStatus(res, html, HTTP_OK);
            assertStringIncludes(html, '>UP</p>');
            assertNotMatch(html, /class="pill"/);
        }, { sha: STATUS_SHA });
    },
);

Deno.test('GET /status page is Down when postgres is',
async () => {
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status');
        const html = await res.text();
        assertHtmlStatus(
            res, html, HTTP_SERVICE_UNAVAILABLE,
        );
        assertStringIncludes(
            html,
            'status-card max-w-md p-8 text-center"\n'
            + ' data-tone="error">',
        );
        assertStringIncludes(html, '>DOWN</p>');
        assertStringIncludes(
            html,
            '<span class="pill" data-tone="error">'
            + 'API down</span>',
        );
    }, { sha: STATUS_SHA }, async () => 'down');
});

// The API answered, so /status names it down: a timeout is
// reported only by the hop that waited.
Deno.test('GET /status is down when the probe times out',
async () => {
    await withServer({}, undefined, async (base) => {
        const res = await fetch(base + '/status', JSON_ASK);
        assertStrictEquals(
            res.status, HTTP_SERVICE_UNAVAILABLE,
        );
        assertEquals(await res.json(), {
            'git-sha': STATUS_SHA,
            up: false,
            components: { api: 'down' },
            'counted-as': LOOPBACK,
        });
        const page = await fetch(base + '/status');
        const html = await page.text();
        assertHtmlStatus(
            page, html, HTTP_SERVICE_UNAVAILABLE,
        );
        assertStringIncludes(
            html,
            '<span class="pill" data-tone="error">'
            + 'API down</span>',
        );
    }, { sha: STATUS_SHA }, async () => 'timeout');
});

Deno.test(
    'GET /status omits an unpublished asset link',
    async () => {
        await withServer({
            'asset-manifest.json': JSON.stringify({
                'styles.css': '../styles.css',
                'favicon.svg': 'favicon.svg',
            }),
        }, undefined, async (base) => {
            const res = await fetch(base + '/status');
            const html = await res.text();
            assertHtmlStatus(res, html, HTTP_OK);
            assertNotMatch(html, /<link/);
            assertStringIncludes(html, '>UP</p>');
        }, { sha: STATUS_SHA });
    },
);

Deno.test('GET /status loads its published script',
async () => {
    await withServer({
        'asset-manifest.json': JSON.stringify({
            'status-refresh.js':
                'status-refresh.0123abcd0123abcd.js',
        }),
    }, undefined, async (base) => {
        const res = await fetch(base + '/status');
        const html = await res.text();
        assertHtmlStatus(res, html, HTTP_OK);
        assertStringIncludes(
            html,
            '<script src="/assets/'
            + 'status-refresh.0123abcd0123abcd.js"'
            + ' defer></script>',
        );
        assertStringIncludes(
            html, '<div id="status-live" aria-live="polite">',
        );
        assertStringIncludes(
            html,
            '<span class="pill" data-tone="error">'
            + 'Timeout</span>',
        );
    }, { sha: STATUS_SHA });
});

Deno.test('GET /api/status answers the system status',
async () => {
    await withServer({}, undefined, async (base, logs) => {
        const res = await fetch(base + '/api/status');
        assertStrictEquals(res.status, HTTP_OK);
        assertStrictEquals(
            res.headers.get('cache-control'),
            NO_STORE,
        );
        assertEquals(await res.json(), {
            'git-sha': STATUS_SHA,
            up: true,
            components: { postgres: 'up' },
        });
        const requestId = res.headers.get('request-id');
        assertStrictEquals(typeof requestId, 'string');
        const last = logs[logs.length - 1];
        assert(last !== undefined);
        assertStrictEquals(last['path'], '/api/status');
        assertStrictEquals(last['status'], HTTP_OK);
        assertStrictEquals(last['requestId'], requestId);
        assertStrictEquals(
            last['operationId'], undefined,
        );
    }, { sha: STATUS_SHA });
});

// A listener whose mail tells when close() began to wait
// on it: `draining` resolves as its supervisor is first
// asked whether its work has settled, which close() asks
// only once the server has shut down.
async function drainingListener(
    log: (line: Record<string, unknown>) => void,
): Promise<{
    readonly listener: HttpListener;
    readonly mail: Mail;
    readonly draining: Promise<void>;
    readonly root: string;
}> {
    const mail = recordingMail();
    const { promise: draining, resolve: drainBegan } =
        Promise.withResolvers<void>();
    const root = await Deno.makeTempDir({ prefix: 'fusion-http-' });
    const listener = await listenHttp({
        adapter: memoryDbAdapter(),
        staticRoot: root,
        port: 0,
        host: '127.0.0.1',
        log,
        clientAddress: 'socket',
        commit: TEST_COMMIT,
        mail: {
            ...mail,
            supervisor: {
                run: (label, requestId, work) => {
                    mail.supervisor.run(label, requestId, work);
                },
                settled: () => {
                    drainBegan();
                    return mail.supervisor.settled();
                },
            },
        },
    });
    return { listener, mail, draining, root };
}

// Which came first: close() resolving, or close() asking
// the supervisor. A close that never asks is 'closed'.
function closedOrDraining(
    closing: Promise<void>,
    draining: Promise<void>,
): Promise<'closed' | 'draining'> {
    return Promise.race([
        closing.then(() => 'closed' as const),
        draining.then(() => 'draining' as const),
    ]);
}

// Review Focus 5: a server stopped while work it started
// after a response is still running waits for that work.
Deno.test('close awaits supervised work', async () => {
    const { listener, mail, draining, root } =
        await drainingListener(() => {});
    const work = Promise.withResolvers<void>();
    mail.supervisor.run('pending', 'request-1', () => work.promise);
    let closed = false;
    const closing = listener.close().then(() => {
        closed = true;
    });
    try {
        assertStrictEquals(
            await closedOrDraining(closing, draining), 'draining',
        );
        // One macrotask: every microtask a close that did
        // not wait would need has run.
        await new Promise((resolve) => setTimeout(resolve, 0));
        assertStrictEquals(closed, false);
    } finally {
        work.resolve();
        await mail.supervisor.settled();
        await closing;
        await Deno.remove(root, { recursive: true });
    }
    assertStrictEquals(closed, true);
});

// The wait is bounded, so a send that hangs cannot hold a
// stopping server past its grace period: close() gives up
// at MAIL_DRAIN_MS, never before, and says so.
Deno.test('close gives up after MAIL_DRAIN_MS', async () => {
    const logs: Record<string, unknown>[] = [];
    const { listener, mail, draining, root } =
        await drainingListener((line) => {
            logs.push(line);
        });
    const work = Promise.withResolvers<void>();
    mail.supervisor.run('hung', 'request-1', () => work.promise);
    const time = new FakeTime();
    let closed = false;
    const closing = listener.close().then(() => {
        closed = true;
    });
    try {
        assertStrictEquals(
            await closedOrDraining(closing, draining), 'draining',
        );
        time.tick(MAIL_DRAIN_MS - 1);
        await time.runMicrotasks();
        assertStrictEquals(closed, false);
        assertEquals(logs, []);
        time.tick(1);
        await closing;
        assertEquals(
            logs.map(({ at, ...line }) => {
                assertMatch(String(at), ZULU_6);
                return line;
            }),
            [{
                level: 'warn',
                message: 'supervised work cut short',
                gitSha: TEST_GIT_SHA,
            }],
        );
    } finally {
        time.restore();
        // The work is the test's to end, so nothing dangles.
        work.resolve();
        await mail.supervisor.settled();
        await closing;
        await Deno.remove(root, { recursive: true });
    }
});

// Methods Fetch's Request writes in upper case however they
// arrive, each spelled otherwise: the API would read another
// method than the one sent.
const RESPELLED_METHODS = [
    'post', 'Post', 'pOsT', 'get', 'Head', 'delete', 'options',
    'put',
];
// Methods Fetch's Request refuses in any case. CONNECT in
// upper case has a test of its own: Deno's parser takes it
// only with a target in authority form.
const FORBIDDEN_METHODS = [
    'TRACE', 'trace', 'TRACK', 'connect', 'Connect',
];
// Spelled as the API reads them, PATCH and FOO among them,
// which Fetch neither respells nor refuses.
const PASSED_METHODS = [
    'GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH',
    'FOO', 'patch',
];
// An /api/ path, a static file, and the listener's /status.
const METHOD_PATHS = ['/api/ideas', '/a.txt', '/status'];
const METHOD_FILES = { 'a.txt': 'hi' };

// A request of `method` to `path`, its body `body`.
function methodAsk(
    base: string,
    method: string,
    path: string,
    body: string,
): Promise<RawAnswer> {
    const bytes = new TextEncoder().encode(body);
    return rawExchange(
        base,
        method,
        path,
        { 'Content-Length': String(bytes.byteLength) },
        bytes,
    );
}

// A handler that answers 200 and counts what reached it.
function countingHandler(): {
    readonly handle: RequestHandler;
    handled(): number;
} {
    let handled = 0;
    return {
        handle: async () => {
            handled += 1;
            return new Response('{}', { status: HTTP_OK });
        },
        handled: () => handled,
    };
}

// RFC 9110 §9.1: a method is case-sensitive, and one a
// server does not implement is 501. The listener hands the
// API a Fetch Request, which would respell or refuse these,
// so it refuses them first, wherever they are sent.
Deno.test('a method the API cannot read as sent is 501',
async () => {
    const door = countingHandler();
    await withServer(METHOD_FILES, door.handle, async (base) => {
        for (const method of RESPELLED_METHODS) {
            for (const path of METHOD_PATHS) {
                for (const body of ['', '{}']) {
                    const res = await methodAsk(
                        base, method, path, body,
                    );
                    assertStrictEquals(
                        res.status, HTTP_NOT_IMPLEMENTED,
                        method + ' ' + path + ' ' + body,
                    );
                }
            }
        }
        for (const method of FORBIDDEN_METHODS) {
            for (const path of METHOD_PATHS) {
                const res = await methodAsk(base, method, path, '');
                assertStrictEquals(
                    res.status, HTTP_NOT_IMPLEMENTED,
                    method + ' ' + path,
                );
            }
        }
        assertStrictEquals(door.handled(), 0);
    }, TEST_COMMIT);
});

// The 501 is the listener's own, in its house form, and its
// record names the method as it arrived.
Deno.test('the 501 says the method is not implemented',
async () => {
    const door = countingHandler();
    await withServer(METHOD_FILES, door.handle,
    async (base, logs) => {
        const res = await methodAsk(
            base, 'pOsT', '/api/ideas', '{}',
        );
        assertStrictEquals(res.status, HTTP_NOT_IMPLEMENTED);
        assertStrictEquals(
            res.header('content-type'),
            'application/json; charset=utf-8',
        );
        assertStrictEquals(res.header('cache-control'), NO_STORE);
        assertEquals(
            JSON.parse(new TextDecoder().decode(res.body)),
            { error: 'method not implemented' },
        );
        assertStrictEquals(logs.length, 1);
        const last = logs.at(-1);
        assertEquals(
            [last?.['method'], last?.['path'], last?.['status']],
            ['pOsT', '/api/ideas', HTTP_NOT_IMPLEMENTED],
        );
        // Refused before its body is read: read first, a body
        // past the cap would be 413.
        const padded = await methodAsk(
            base, 'post', '/api/authentication/authorize',
            'x'.repeat(AUTHENTICATION_BODY_MAX_BYTES + 1),
        );
        assertStrictEquals(padded.status, HTTP_NOT_IMPLEMENTED);
        assertStrictEquals(door.handled(), 0);
    }, TEST_COMMIT);
});

// A method spelled as the API reads it is answered by its
// route: a file to GET and HEAD, the API reached by any
// method, PATCH and FOO too; and no method at all is answered
// 500.
Deno.test('a method spelled as the API reads it is answered by its'
    + ' route',
async () => {
    const door = countingHandler();
    await withServer(METHOD_FILES, door.handle, async (base) => {
        const got = await methodAsk(base, 'GET', '/a.txt', '');
        assertEquals(
            [got.status, new TextDecoder().decode(got.body)],
            [HTTP_OK, 'hi'],
        );
        const head = await methodAsk(base, 'HEAD', '/a.txt', '');
        assertEquals(
            [head.status, head.body.byteLength], [HTTP_OK, 0],
        );
        for (const method of PASSED_METHODS) {
            const res = await methodAsk(
                base, method, '/api/ideas', '',
            );
            assertStrictEquals(res.status, HTTP_OK, method);
        }
        assertStrictEquals(door.handled(), PASSED_METHODS.length);
        for (
            const method of [
                ...PASSED_METHODS, ...RESPELLED_METHODS,
                ...FORBIDDEN_METHODS,
            ]
        ) {
            for (const path of METHOD_PATHS) {
                for (const body of ['', '{}']) {
                    const res = await methodAsk(
                        base, method, path, body,
                    );
                    assert(
                        res.status !== HTTP_INTERNAL_ERROR,
                        method + ' ' + path + ' ' + body,
                    );
                }
            }
        }
    }, TEST_COMMIT);
    await withServer({}, undefined, async (base) => {
        for (const method of ['PATCH', 'FOO']) {
            const res = await methodAsk(
                base, method, '/api/ideas', '',
            );
            assertEquals(
                [
                    res.status,
                    JSON.parse(new TextDecoder().decode(res.body)),
                ],
                [
                    HTTP_BAD_REQUEST,
                    { error: 'Operation-ID is required' },
                ],
                method,
            );
        }
    }, TEST_COMMIT);
});

// A refused method never reaches the sign-in throttle: a
// client's five a minute are all there after it.
Deno.test('a refused method spends nothing of the sign-in minute',
async () => {
    const door = countingHandler();
    await withServer({}, door.handle, async (base) => {
        const path = '/api/authentication/authorize';
        for (let i = 0; i <= AUTH_THROTTLE_LIMIT; i++) {
            const res = await methodAsk(base, 'post', path, '');
            assertStrictEquals(res.status, HTTP_NOT_IMPLEMENTED);
        }
        for (let i = 0; i < AUTH_THROTTLE_LIMIT; i++) {
            const res = await methodAsk(base, 'POST', path, '');
            assertStrictEquals(res.status, HTTP_OK);
        }
        assertStrictEquals(door.handled(), AUTH_THROTTLE_LIMIT);
    }, TEST_COMMIT);
});

// CONNECT names an authority. With a path as its target
// Deno's parser refuses it 400 before the listener sees it;
// with an authority it reaches the listener, which refuses it
// 501, as it refuses every method Fetch forbids.
Deno.test('CONNECT is refused by the parser or the listener',
async () => {
    const door = countingHandler();
    await withServer({}, door.handle, async (base, logs) => {
        const pathForm = await methodAsk(
            base, 'CONNECT', '/api/ideas', '',
        );
        assertStrictEquals(pathForm.status, HTTP_BAD_REQUEST);
        assertStrictEquals(logs.length, 0);
        const authorityForm = await methodAsk(
            base, 'CONNECT', '127.0.0.1:443', '',
        );
        assertStrictEquals(
            authorityForm.status, HTTP_NOT_IMPLEMENTED,
        );
        assertEquals(
            logs.map((record) => [record['method'], record['status']]),
            [['CONNECT', HTTP_NOT_IMPLEMENTED]],
        );
        assertStrictEquals(door.handled(), 0);
    }, TEST_COMMIT);
});
