// HTTP adapter. Deno.serve (Request, info) → the API's
// handler → Response. Static files from the composed
// site root.

import {
    extname,
    relative,
    resolve,
    SEPARATOR,
} from '@std/path';
import { requestHandlerFor } from '../api/api.ts';
import { type DbAdapter, errorClassOf } from '../api/db.ts';
import type { Mail } from '../api/mail.ts';
import { notificationStreamEndOf } from
    '../api/notification-hub.ts';
import { withBuildMeta } from './build-meta.ts';
import {
    HTTP_ACCEPTED,
    HTTP_INTERNAL_ERROR,
    HTTP_METHOD_NOT_ALLOWED,
    HTTP_NOT_FOUND,
    HTTP_NOT_IMPLEMENTED,
    HTTP_OK,
    HTTP_PAYLOAD_TOO_LARGE,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import {
    REQUEST_HEADERS,
    requestHeaderOf,
} from '../api/request-header-names.ts';
import { REQUEST_ID_HEADER } from '../shared/message-id-fields.ts';
import { msSinceMonotonic } from '../shared/types.ts';
import {
    API_STATUS_WAIT_MS,
    apiState,
    apiStatusUrl,
} from './api-status.ts';
import { logStampUtc } from './log-stamp.ts';
import {
    type ComponentState,
    everyComponentUp,
    type RunningCommit,
    systemStatusOf,
} from '../shared/system-status.ts';
import {
    jsonRequested,
    statusAssets,
    statusPageHtml,
    type StatusComponents,
} from './status-page.ts';
import {
    type ClientAddressSource,
    type ClientNetwork,
    clientNetworkOf,
    UNNAMED_CLIENT,
} from './client-address.ts';
import {
    createAuthThrottle,
    isAuthenticationPath,
    isAuthThrottlePath,
    isAuthTokenPath,
    isSignUpPath,
    signUpLimitsOf,
    type AuthThrottle,
    type SignUpLimits,
} from './throttle.ts';

export const REQUEST_BODY_MAX_BYTES = 1_048_576;

// Every authentication route's. A token or a password rides
// a header line, never the body, so a real one is far
// smaller; and what these routes store may be charged to no
// one's write budget.
export const AUTHENTICATION_BODY_MAX_BYTES = 4096;
export const DRAIN_TIMEOUT_MS = 10_000;
// How long close() then waits for supervised work, a mail
// sent after its response. The two together stay inside
// compose's 15 s stop_grace_period.
export const MAIL_DRAIN_MS = 4_000;
export const HASHED_CACHE_CONTROL =
    'public, max-age=31536000, immutable';
export const NO_STORE = 'no-store';

// A page is a few kilobytes on the local disk; a read that
// has not finished by now is a stalled disk, not a slow one.
const PAGE_READ_TIMEOUT_MS = 5_000;

// The nine directives the page metas carried. A header
// governs from the first byte; a meta governs only from
// its parse point and browsers ignore frame-ancestors in
// meta. HTML only: API.svg is its own document under
// <object> with an inline <style>; JSON never becomes a
// document.
export const CONTENT_SECURITY_POLICY =
    "default-src 'self'; script-src 'self';"
    + " style-src 'self';"
    + " style-src-attr 'unsafe-inline';"
    + " font-src 'self'; img-src 'self' data:;"
    + " frame-ancestors 'none'; base-uri 'self';"
    + " form-action 'self'";

const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';

// A page never takes this path: servePage answers it.
const MIME_BY_EXT: Readonly<Record<string, string>> = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
};

const LOG_ENCODER = new TextEncoder();

// The /status member that names the network a caller is
// counted under; a 429's record names the unnamed one by it.
const COUNTED_AS = 'counted-as';

// The listener hands the API a Fetch Request, which writes
// these six in upper case however they arrive (Fetch,
// "normalize a method") and refuses these three in any case
// (Fetch, "forbidden method").
const FETCH_UPPER_CASED_METHODS: ReadonlySet<string> = new Set([
    'DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT',
]);
const FETCH_FORBIDDEN_METHODS: ReadonlySet<string> = new Set([
    'CONNECT', 'TRACE', 'TRACK',
]);

// Whether the API would read `method` as it arrived. A
// method is case-sensitive (RFC 9110 §9.1), so `post` is not
// POST, and a Fetch Request would make it so; and a Request
// cannot carry a forbidden method at all. The parser has
// already refused a method that is not a token.
function readAsSent(method: string): boolean {
    const upper = method.toUpperCase();
    if (FETCH_FORBIDDEN_METHODS.has(upper)) return false;
    return !FETCH_UPPER_CASED_METHODS.has(upper) || upper === method;
}

export type RequestHandler = (
    adapter: DbAdapter,
    request: Request,
) => Promise<Response>;

export type RequestLog = (
    fields: Record<string, unknown>,
) => void;

const STATUS_VARY = 'Accept, Content-Type';

export interface HttpListenOptions {
    readonly adapter: DbAdapter;
    readonly staticRoot: string;
    readonly port: number;
    readonly host?: string;
    readonly handle?: RequestHandler;
    readonly log?: RequestLog;
    readonly drainMs?: number;
    readonly apiStatusWaitMs?: number;
    // Where a caller's address is read, for every count kept
    // by client and the /status member that names it.
    readonly clientAddress: ClientAddressSource;
    readonly commit: RunningCommit;
    // What the API's mail doors send through; close()
    // waits on its supervisor.
    readonly mail: Mail;
}

export interface HttpListener {
    readonly port: number;
    close(): Promise<void>;
}

type BodyRead =
    | {
        readonly kind: 'bytes';
        readonly bytes: Uint8Array<ArrayBuffer>;
    }
    | { readonly kind: 'empty' }
    | { readonly kind: 'too-large' };

// name.hash.ext — eight or more hex digits. Fixed names
// such as app.js must not match.
export function isHashedAssetName(name: string): boolean {
    return /\.[0-9a-f]{8,}\.[a-z0-9]+$/i.test(name);
}

export function staticCacheControl(name: string): string {
    if (isHashedAssetName(name)) {
        return HASHED_CACHE_CONTROL;
    }
    return NO_STORE;
}

function stripApiMount(
    pathname: string,
): string | undefined {
    if (!pathname.startsWith('/api/')) {
        return undefined;
    }
    return pathname.slice('/api'.length);
}

// The API's URL for a request's: the same host and query, the
// path under the mount. The path is set on a copy, never
// resolved as a reference, so a path that begins with // is a
// path and never a host. Undefined when not under the mount.
function apiUrlOf(url: URL): URL | undefined {
    const resource = stripApiMount(url.pathname);
    if (resource === undefined) return undefined;
    const apiUrl = new URL(url);
    apiUrl.pathname = resource;
    return apiUrl;
}

function headerLine(
    value: string | null,
): string | undefined {
    if (value === null || value === '') return undefined;
    return value;
}

export function safeStaticPath(
    root: string,
    urlPath: string,
): string | undefined {
    let decoded: string;
    try {
        decoded = decodeURIComponent(urlPath);
    } catch {
        return undefined;
    }
    if (decoded.includes('\0')) return undefined;
    const trimmed = decoded.replace(/^\/+/, '');
    if (trimmed === '') return undefined;
    const rootFull = resolve(root);
    const full = resolve(rootFull, trimmed);
    const rel = relative(rootFull, full);
    if (rel === '' || rel.startsWith('..')) {
        return undefined;
    }
    if (rel.split(SEPARATOR).includes('..')) {
        return undefined;
    }
    return full;
}

function isDocumentNavigation(
    request: Request,
): boolean {
    return request.method === 'GET'
        && headerLine(
            requestHeaderOf(
                request.headers,
                REQUEST_HEADERS.secFetchMode,
            ),
        ) === 'navigate';
}

function gzipAccepted(header: string | null): boolean {
    if (header === null || header === '') return false;
    for (const raw of header.split(',')) {
        const parts = raw.trim().split(';');
        const coding = (parts[0] ?? '').trim()
            .toLowerCase();
        if (coding !== 'gzip') continue;
        let q = 1;
        for (const param of parts.slice(1)) {
            const trimmed = param.trim();
            const eq = trimmed.indexOf('=');
            if (eq === -1) continue;
            const key = trimmed.slice(0, eq).trim()
                .toLowerCase();
            if (key !== 'q') continue;
            const value = Number(
                trimmed.slice(eq + 1).trim(),
            );
            q = Number.isFinite(value) ? value : 0;
        }
        if (q > 0) return true;
    }
    return false;
}

async function sidecarStat(
    filePath: string,
): Promise<Deno.FileInfo | undefined> {
    try {
        const info = await Deno.stat(filePath + '.gz');
        if (info.isFile) return info;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return undefined;
        }
        throw error;
    }
    return undefined;
}

async function existingStaticFile(
    root: string,
    urlPath: string,
): Promise<string | undefined> {
    if (urlPath.toLowerCase().endsWith('.gz')) {
        return undefined;
    }
    const filePath = safeStaticPath(root, urlPath);
    if (filePath === undefined) return undefined;
    try {
        const info = await Deno.stat(filePath);
        if (info.isFile) return filePath;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return undefined;
        }
        throw error;
    }
    return undefined;
}

function contentLengthOf(
    request: Request,
): number | undefined {
    const raw = requestHeaderOf(
        request.headers,
        REQUEST_HEADERS.contentLength,
    );
    if (raw === null) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return undefined;
    return n;
}

function concatBytes(
    chunks: readonly Uint8Array[],
    size: number,
): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

function bodyMaxBytesOf(apiUrl: URL | undefined): number {
    return apiUrl !== undefined
        && isAuthenticationPath(apiUrl.pathname)
        ? AUTHENTICATION_BODY_MAX_BYTES
        : REQUEST_BODY_MAX_BYTES;
}

async function readCappedBody(
    request: Request,
    maxBytes: number,
): Promise<BodyRead> {
    const declared = contentLengthOf(request);
    if (declared !== undefined
        && declared > maxBytes) {
        if (request.body !== null) {
            await request.body.cancel();
        }
        return { kind: 'too-large' };
    }
    if (request.body === null) {
        return { kind: 'empty' };
    }
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel();
            return { kind: 'too-large' };
        }
        chunks.push(value);
    }
    reader.releaseLock();
    if (size === 0) return { kind: 'empty' };
    return {
        kind: 'bytes',
        bytes: concatBytes(chunks, size),
    };
}

function apiRequest(
    request: Request,
    body: Uint8Array<ArrayBuffer> | undefined,
    url: URL,
): Request {
    const method = request.method;
    const init: RequestInit = {
        method,
        headers: request.headers,
    };
    if (body !== undefined
        && method !== 'GET'
        && method !== 'HEAD') {
        init.body = body;
    }
    return new Request(url, init);
}

// The server's defaults for an answer under /api: no-store
// unless the handler set a cache-control. The default is
// placed on the response handed in, which is returned. The
// documentation's replay calls this too, so a sample shows
// the headers the server sends.
export function withApiResponseDefaults(
    response: Response,
): Response {
    if (!response.headers.has('cache-control')) {
        response.headers.set('Cache-Control', NO_STORE);
    }
    return response;
}

// The one 429 the listener answers, for the sign-in
// throttle and for sign-up's day alike, so a caller cannot
// tell which limit it met.
function tooManyRequests(): Response {
    return jsonResponse(
        HTTP_TOO_MANY_REQUESTS,
        { error: 'too many requests' },
    );
}

// Which limit a 429 the listener answers met, for its record.
type ListenerLimit = 'minute' | 'day';

// What a listener 429's record adds to the request's: the
// limit, and, where the caller's address could not be read,
// the name every such caller is counted under, as /status
// shows it. Never an address.
function refusalFieldsOf(
    limit: ListenerLimit,
    client: ClientNetwork,
): Readonly<Record<string, string>> {
    return client.network === UNNAMED_CLIENT
        ? { limit, [COUNTED_AS]: UNNAMED_CLIENT }
        : { limit };
}

function jsonResponse(
    status: number,
    body: Readonly<Record<string, string>>,
    extra?: Readonly<Record<string, string>>,
): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type':
                'application/json; charset=utf-8',
            'Cache-Control': NO_STORE,
            ...(extra ?? {}),
        },
    });
}

// The system's status, and the network the caller is
// counted under, from the reading the throttle takes: the
// release check of FA_CLIENT_ADDRESS. /api/status, the API's
// own, names no caller.
function statusDocument(
    commit: RunningCommit,
    components: StatusComponents,
    client: ClientNetwork,
): {
    readonly status: number;
    readonly response: Response;
} {
    const systemStatus = systemStatusOf(
        commit, components, Date.now(),
    );
    const status = systemStatus.up
        ? HTTP_OK
        : HTTP_SERVICE_UNAVAILABLE;
    const callerStatus = {
        ...systemStatus,
        [COUNTED_AS]: client.network,
    };
    const response = new Response(JSON.stringify(callerStatus), {
        status,
        headers: {
            'Content-Type':
                'application/json; charset=utf-8',
            'Cache-Control': NO_STORE,
            Vary: STATUS_VARY,
        },
    });
    return { status, response };
}

function htmlStatus(
    status: number,
    html: string,
): Response {
    return new Response(html, {
        status,
        headers: {
            'Content-Type': HTML_CONTENT_TYPE,
            'Cache-Control': NO_STORE,
            'Content-Security-Policy':
                CONTENT_SECURITY_POLICY,
            Vary: STATUS_VARY,
        },
    });
}

async function statusHtml(
    commit: RunningCommit,
    components: StatusComponents,
    staticRoot: string,
): Promise<{
    readonly status: number;
    readonly response: Response;
}> {
    const up = everyComponentUp(components);
    const status = up
        ? HTTP_OK
        : HTTP_SERVICE_UNAVAILABLE;
    const assets = await statusAssets(staticRoot);
    return {
        status,
        response: htmlStatus(
            status,
            statusPageHtml(
                commit, components, assets, Date.now(),
            ),
        ),
    };
}

function internalError(): Response {
    return jsonResponse(
        HTTP_INTERNAL_ERROR,
        { error: 'internal error' },
    );
}

async function serveStatic(
    request: Request,
    filePath: string,
    gitSha: string,
): Promise<Response> {
    const method = request.method;
    if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse(
            HTTP_METHOD_NOT_ALLOWED,
            { error: 'Method not allowed' },
            { Allow: 'GET, HEAD' },
        );
    }
    const urlPath = new URL(request.url).pathname;
    if (urlPath.toLowerCase().endsWith('.gz')) {
        return jsonResponse(
            HTTP_NOT_FOUND, { error: 'Not found' },
        );
    }
    let info: Deno.FileInfo;
    try {
        info = await Deno.stat(filePath);
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return jsonResponse(
                HTTP_NOT_FOUND, { error: 'Not found' },
            );
        }
        throw error;
    }
    if (!info.isFile) {
        return jsonResponse(
            HTTP_NOT_FOUND, { error: 'Not found' },
        );
    }
    const ext = extname(filePath).toLowerCase();
    if (ext === '.html') {
        return servePage(request, filePath, gitSha);
    }
    const sidecar = await sidecarStat(filePath);
    const useGzip = sidecar !== undefined
        && gzipAccepted(
            requestHeaderOf(
                request.headers,
                REQUEST_HEADERS.acceptEncoding,
            ),
        );
    const servePath = useGzip
        ? filePath + '.gz'
        : filePath;
    const size = useGzip && sidecar !== undefined
        ? sidecar.size
        : info.size;
    const mime = MIME_BY_EXT[ext]
        ?? 'application/octet-stream';
    const name = filePath.split(SEPARATOR).pop() ?? '';
    const headers: Record<string, string> = {
        'Content-Type': mime,
        'Content-Length': String(size),
        'Cache-Control': staticCacheControl(name),
    };
    if (sidecar !== undefined) {
        headers['Vary'] = 'Accept-Encoding';
    }
    if (useGzip) {
        headers['Content-Encoding'] = 'gzip';
    }
    if (method === 'HEAD') {
        return new Response(null, {
            status: 200,
            headers,
        });
    }
    let file: Deno.FsFile;
    try {
        file = await Deno.open(servePath, { read: true });
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return jsonResponse(
                HTTP_NOT_FOUND, { error: 'Not found' },
            );
        }
        throw error;
    }
    try {
        return new Response(file.readable, {
            status: 200,
            headers,
        });
    } catch (error) {
        file.close();
        throw error;
    }
}

async function gzipped(
    bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
    const source = new Blob([bytes]).stream()
        .pipeThrough(
            new CompressionStream('gzip'),
        );
    return new Uint8Array(
        await new Response(source).arrayBuffer(),
    );
}

// A page names the build, so its bytes are made per
// response: no sidecar can hold them. The coding is chosen
// per request, so every page varies on Accept-Encoding.
async function servePage(
    request: Request,
    filePath: string,
    gitSha: string,
): Promise<Response> {
    let text: string;
    try {
        text = await Deno.readTextFile(filePath, {
            signal: AbortSignal.timeout(PAGE_READ_TIMEOUT_MS),
        });
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return jsonResponse(
                HTTP_NOT_FOUND, { error: 'Not found' },
            );
        }
        throw error;
    }
    const page = new TextEncoder().encode(
        withBuildMeta(text, gitSha),
    );
    const useGzip = gzipAccepted(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.acceptEncoding,
        ),
    );
    const bytes = useGzip ? await gzipped(page) : page;
    const headers: Record<string, string> = {
        'Content-Type': HTML_CONTENT_TYPE,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': NO_STORE,
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
        Vary: 'Accept-Encoding',
    };
    if (useGzip) {
        headers['Content-Encoding'] = 'gzip';
    }
    return new Response(
        request.method === 'HEAD' ? null : bytes,
        { status: 200, headers },
    );
}

async function serveMiss(
    request: Request,
    root: string,
    gitSha: string,
): Promise<Response> {
    if (isDocumentNavigation(request)) {
        const notFound = await existingStaticFile(
            root, '/not-found/index.html',
        );
        if (notFound !== undefined) {
            return serveStatic(request, notFound, gitSha);
        }
    }
    return jsonResponse(
        HTTP_NOT_FOUND, { error: 'Not found' },
    );
}

function grantTypeOf(
    bytes: Uint8Array<ArrayBuffer>,
): string | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(
            new TextDecoder().decode(bytes),
        );
    } catch {
        return undefined;
    }
    if (parsed === null
        || typeof parsed !== 'object'
        || Array.isArray(parsed)) {
        return undefined;
    }
    const grantType = (parsed as {
        readonly grant_type?: unknown;
    }).grant_type;
    return typeof grantType === 'string'
        ? grantType
        : undefined;
}

function levelFor(
    status: number,
): 'info' | 'warn' | 'error' {
    if (status >= 500) return 'error';
    if (status >= 400) return 'warn';
    return 'info';
}

function operationIdOf(
    request: Request,
): string | undefined {
    const raw = requestHeaderOf(
        request.headers,
        REQUEST_HEADERS.operationId,
    );
    if (raw === null || raw === '') return undefined;
    return raw;
}

function defaultLog(fields: Record<string, unknown>): void {
    Deno.stdout.writeSync(
        LOG_ENCODER.encode(JSON.stringify(fields) + '\n'),
    );
}

// latencyMs measures to response CONSTRUCTION, not to
// the last byte: serveStatic hands Deno.serve a streaming
// file body, and this line fires when the handler returns.
// A static asset's transfer time is therefore outside it.
function logRequest(
    options: HttpListenOptions,
    log: RequestLog,
    request: Request,
    response: Response | undefined,
    status: number,
    started: number,
    refusal: Readonly<Record<string, string>> | undefined,
): void {
    const method = request.method;
    const fields: Record<string, unknown> = {
        at: logStampUtc(),
        level: levelFor(status),
        method,
        path: new URL(request.url).pathname,
        status,
        latencyMs: msSinceMonotonic(started),
        gitSha: options.commit.sha,
        ...refusal,
    };
    const operationId = operationIdOf(request);
    if (operationId !== undefined) {
        fields['operationId'] = operationId;
    }
    const requestId = response === undefined
        ? undefined
        : requestIdOf(response);
    if (requestId !== undefined) {
        fields['requestId'] = requestId;
    }
    log(fields);
}

function requestIdOf(response: Response): string | undefined {
    const requestId = response.headers.get(REQUEST_ID_HEADER);
    if (requestId === null || requestId === '') return undefined;
    return requestId;
}

// A notification stream's second record, written as it
// ends: how long it held and why it ended. Its request
// record was written as it opened. The end settles outside
// any request, so a log that throws here fails this record
// alone and is named by its class, never its message.
function logStreamEnd(
    options: HttpListenOptions,
    log: RequestLog,
    request: Request,
    response: Response,
): void {
    const ended = notificationStreamEndOf(response);
    if (ended === undefined) return;
    const fields: Record<string, unknown> = {
        level: 'info',
        message: 'notification stream ended',
        method: request.method,
        path: new URL(request.url).pathname,
        gitSha: options.commit.sha,
    };
    const requestId = requestIdOf(response);
    if (requestId !== undefined) {
        fields['requestId'] = requestId;
    }
    void ended.then((end) => {
        try {
            log({
                at: logStampUtc(),
                ...fields,
                durationMs: end.durationMs,
                reason: end.reason,
            });
        } catch (error) {
            console.error('notification stream end record failed', {
                error: errorClassOf(error),
            });
        }
    });
}

function remoteHostname(
    addr: Deno.Addr,
): string | undefined {
    if (addr.transport !== 'tcp'
        && addr.transport !== 'udp') {
        return undefined;
    }
    return addr.hostname;
}

async function dispatch(
    request: Request,
    info: Deno.ServeHandlerInfo,
    options: HttpListenOptions,
    handle: RequestHandler,
    log: RequestLog,
    throttle: AuthThrottle,
    signUpLimits: SignUpLimits,
    askApiState: () => Promise<ComponentState>,
): Promise<Response> {
    const started = performance.now();
    let status = HTTP_INTERNAL_ERROR;
    let response: Response | undefined;
    // Set where the listener answers 429 itself.
    let refusal: Readonly<Record<string, string>> | undefined;
    try {
        // Ahead of everything: a method this server does not
        // implement as sent (RFC 9110 §15.6.2).
        if (!readAsSent(request.method)) {
            status = HTTP_NOT_IMPLEMENTED;
            response = jsonResponse(
                HTTP_NOT_IMPLEMENTED,
                { error: 'method not implemented' },
            );
            return response;
        }
        const url = new URL(request.url);
        const apiUrl = apiUrlOf(url);
        const client = clientNetworkOf(
            options.clientAddress,
            remoteHostname(info.remoteAddr),
            headerLine(requestHeaderOf(
                request.headers, REQUEST_HEADERS.cfConnectingIp,
            )),
        );
        const body = await readCappedBody(
            request,
            bodyMaxBytesOf(apiUrl),
        );
        if (body.kind === 'too-large') {
            status = HTTP_PAYLOAD_TOO_LARGE;
            response = jsonResponse(
                HTTP_PAYLOAD_TOO_LARGE,
                { error: 'payload too large' },
            );
            return response;
        }
        const pathname = url.pathname;

        // Ahead of the API and the auth throttle:
        // a probe sends no operation-id, stores no
        // pair, and is not counted toward the cap.
        if (request.method === 'GET'
            && pathname === '/status') {
            const wantJson = jsonRequested(
                request.headers,
            );
            const components = { api: await askApiState() };
            const answered = wantJson
                ? statusDocument(
                    options.commit, components, client,
                )
                : await statusHtml(
                    options.commit,
                    components,
                    options.staticRoot,
                );
            status = answered.status;
            response = answered.response;
            return response;
        }

        if (pathname === '/' || pathname === '') {
            const filePath = await existingStaticFile(
                options.staticRoot, '/index.html',
            );
            if (filePath !== undefined) {
                response = await serveStatic(
                    request, filePath, options.commit.sha,
                );
                status = response.status;
                return response;
            }
            response = await serveMiss(
                request, options.staticRoot, options.commit.sha,
            );
            status = response.status;
            return response;
        }

        if (apiUrl !== undefined) {
            const requestPathname = apiUrl.pathname;
            let grantType: string | undefined;
            if (isAuthTokenPath(requestPathname)
                && body.kind === 'bytes') {
                grantType = grantTypeOf(body.bytes);
            }
            if (isAuthThrottlePath(requestPathname)
                && grantType !== 'refresh'
                && grantType !== 'token-exchange'
                && throttle.limited(client.network)) {
                status = HTTP_TOO_MANY_REQUESTS;
                refusal = refusalFieldsOf('minute', client);
                response = tooManyRequests();
                return response;
            }
            const bytes = body.kind === 'bytes'
                ? body.bytes
                : undefined;
            // A method reaches here spelled as the API reads it:
            // the gate above refused every other spelling.
            const asksSignUp = request.method === 'POST'
                && isSignUpPath(requestPathname);
            if (asksSignUp && !signUpLimits.reserve(client)) {
                status = HTTP_TOO_MANY_REQUESTS;
                refusal = refusalFieldsOf('day', client);
                response = tooManyRequests();
                return response;
            }
            let answer: Response | undefined;
            try {
                answer = await handle(
                    options.adapter,
                    apiRequest(request, bytes, apiUrl),
                );
            } finally {
                if (
                    asksSignUp
                    && answer?.status !== HTTP_ACCEPTED
                ) {
                    signUpLimits.giveBack(client);
                }
            }
            response = withApiResponseDefaults(answer);
            status = response.status;
            return response;
        }

        if (pathname.endsWith('/')) {
            const filePath = await existingStaticFile(
                options.staticRoot,
                pathname + 'index.html',
            );
            if (filePath !== undefined) {
                response = await serveStatic(
                    request, filePath, options.commit.sha,
                );
                status = response.status;
                return response;
            }
            response = await serveMiss(
                request, options.staticRoot, options.commit.sha,
            );
            status = response.status;
            return response;
        }

        const filePath = await existingStaticFile(
            options.staticRoot, pathname,
        );
        if (filePath !== undefined) {
            response = await serveStatic(
                request, filePath, options.commit.sha,
            );
            status = response.status;
            return response;
        }
        response = await serveMiss(
            request, options.staticRoot, options.commit.sha,
        );
        status = response.status;
        return response;
    } catch {
        status = HTTP_INTERNAL_ERROR;
        response = internalError();
        return response;
    } finally {
        logRequest(
            options, log, request, response, status, started,
            refusal,
        );
        if (response !== undefined) {
            logStreamEnd(options, log, request, response);
        }
    }
}

async function closeServer(
    server: Deno.HttpServer,
    controller: AbortController,
    drainMs: number,
): Promise<void> {
    const timer = setTimeout(
        () => { controller.abort(); },
        drainMs,
    );
    try {
        await server.shutdown();
        await server.finished;
    } finally {
        clearTimeout(timer);
    }
}

// What close() does once the server has shut down: it
// waits for the mail's supervised work, MAIL_DRAIN_MS at
// most, and says when it gave up. Work cut short is left
// as a crash would leave it, with nothing half-written: a
// ticket that landed and whose mail was never sent, so
// the person asks again; or an invitation with no
// delivery event, which reads as not delivered.
async function drainSupervisedWork(
    options: HttpListenOptions,
    log: RequestLog,
): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cutShort = new Promise<'cut short'>((resolve) => {
        timer = setTimeout(
            () => { resolve('cut short'); },
            MAIL_DRAIN_MS,
        );
    });
    try {
        const drained = await Promise.race([
            options.mail.supervisor.settled()
                .then(() => 'settled' as const),
            cutShort,
        ]);
        if (drained === 'cut short') {
            log({
                at: logStampUtc(),
                level: 'warn',
                message: 'supervised work cut short',
                gitSha: options.commit.sha,
            });
        }
    } finally {
        clearTimeout(timer);
    }
}

// Every API request goes through one handler, which holds
// the running commit and the listener's mail.
export function listenHttp(
    options: HttpListenOptions,
): Promise<HttpListener> {
    const handle = options.handle
        ?? requestHandlerFor(options.commit, options.mail);
    const log = options.log ?? defaultLog;
    const drainMs = options.drainMs ?? DRAIN_TIMEOUT_MS;
    const apiStatusWaitMs = options.apiStatusWaitMs
        ?? API_STATUS_WAIT_MS;
    const throttle = createAuthThrottle(Date.now);
    const signUpLimits = signUpLimitsOf(Date.now);
    const controller = new AbortController();
    // Deno.serve takes no request before onListen, so the
    // URL /status asks is fixed there, from the port
    // bound: options.port may be 0.
    let loopbackStatusUrl: string;
    const askApiState = (): Promise<ComponentState> =>
        apiState(loopbackStatusUrl, apiStatusWaitMs);
    return new Promise((resolveListen, reject) => {
        try {
            const server = Deno.serve({
                port: options.port,
                ...(options.host !== undefined
                    ? { hostname: options.host }
                    : {}),
                signal: controller.signal,
                onListen: (addr) => {
                    loopbackStatusUrl = apiStatusUrl(addr.port);
                    resolveListen({
                        port: addr.port,
                        close: async () => {
                            await closeServer(
                                server, controller, drainMs,
                            );
                            await drainSupervisedWork(
                                options, log,
                            );
                        },
                    });
                },
                onError: internalError,
            }, (request, info) => dispatch(
                request, info, options, handle, log,
                throttle, signUpLimits, askApiState,
            ));
        } catch (error) {
            reject(error);
        }
    });
}
