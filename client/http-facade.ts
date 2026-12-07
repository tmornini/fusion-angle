import {
    UnauthorizedError,
    RequestError,
    HTTP_FORBIDDEN,
    HTTP_NO_CONTENT,
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';
import { OPERATION_ID_HEADER } from '../shared/message-id-fields.ts';
import { principalFromToken } from
    '../shared/access-token-decode.ts';
import { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { splitParts } from '../shared/http-message/multipart.ts';
import {
    HttpMessageError,
    type FieldLine,
} from '../shared/http-message/types.ts';
import { userAgentOf } from '../shared/user-agent.ts';
import { authParam } from './authentication.ts';

// Fetch transport for the server ZIP. Same RequestContext
// verbs as the in-page facade, over real HTTP. No import of
// api/api.ts — that graph stays out of the server client.
// The caller supplies operation-id. This facade does not
// mint one and does not send request-id. A 401
// single-flights a cookie refresh POST carrying that id,
// retries once, and bounces to /auth if the refresh is
// refused. A stream's refused refresh is answered instead,
// and navigates nowhere. A refresh that fails without a
// refusal throws, for a stream as for any request.
// Every request names the page's build as its user-agent.

export type HeaderFields = readonly (readonly [string, string])[];

// A GET answered at its response head. Every variant keeps
// its message. An open stream's message is the head alone:
// the body is the caller's, to read and to cancel, and
// nothing here reads it. Every other answer's body is read
// whole into its message, so nothing is left open behind
// it.
export type HttpStream =
    | {
        readonly kind: 'open';       // 2xx: head only
        readonly message: HttpMessage<void>;
        readonly body: ReadableStream<Uint8Array>;
    }
    | {
        readonly kind: 'refused';    // any other status
        readonly message: HttpMessage<unknown>;
    }
    | {
        // a 401 whose refresh was refused: a stream's
        // is answered, never navigated
        readonly kind: 'session-ended';
        readonly message: HttpMessage<unknown>;
    };

export interface HttpFacade {
    GET<T>(
        resource: string,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    // A collection's parts, each a document's whole
    // message; a 204 is none.
    GETCollection<T>(
        resource: string,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>[]>;
    // A search's matches, in a collection's parts.
    QUERY<T>(
        resource: string,
        body: Record<string, unknown>,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>[]>;
    PUT<T>(
        resource: string,
        payload: Record<string, unknown>,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    PATCH<T>(
        resource: string,
        payload: Record<string, unknown>,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    POST<T>(
        resource: string,
        payload: Record<string, unknown>,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    DELETE<T = unknown>(
        resource: string,
        token: string,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    POSTUnauthenticated<T>(
        resource: string,
        payload: Record<string, unknown>,
        headerFields?: HeaderFields,
    ): Promise<HttpMessage<T>>;
    // A GET whose body stays open, answered at its head.
    // A 401 gets the one refresh and the one more request
    // every other verb's does. A refused refresh answers
    // 'session-ended' and navigates nowhere: the transport's
    // own navigation carries no return target, so the page
    // ends the session. No refusal throws; a refresh that
    // fails without one rejects. `signal` aborts the
    // request and, once it is open, the body.
    GETStream(
        resource: string,
        token: string,
        signal: AbortSignal,
        headerFields?: HeaderFields,
    ): Promise<HttpStream>;
}

// The response's status and header lines, around the octets
// the caller read from it, or none. Fetch has removed any
// content coding already, so a coded response's
// content-encoding and content-length lines, which describe
// octets this message does not hold, are not kept.
// set-cookie stays one line per cookie.
function messageAround<T>(
    response: Response,
    bytes: Uint8Array | undefined,
): HttpMessage<T> {
    const coded = response.headers.has('content-encoding');
    const fields: FieldLine[] = [];
    response.headers.forEach((value, name) => {
        if (name === 'set-cookie') return;
        if (coded && (name === 'content-encoding'
            || name === 'content-length')) return;
        fields.push({ name, value });
    });
    const cookies = typeof response.headers.getSetCookie
        === 'function'
        ? response.headers.getSetCookie()
        : [];
    for (const value of cookies) {
        fields.push({ name: 'set-cookie', value });
    }
    return HttpMessage.fromModel<T>({
        startLine: {
            kind: 'response',
            version: 'HTTP/1.1',
            status: response.status,
            reason: '',
        },
        fields,
        body: bytes !== undefined && bytes.byteLength > 0
            ? Octets.fromBytes(bytes)
            : undefined,
        trailer: undefined,
    });
}

// The response whole: status, header lines, and octets.
async function messageOf<T>(
    response: Response,
): Promise<HttpMessage<T>> {
    return messageAround<T>(
        response, new Uint8Array(await response.arrayBuffer()),
    );
}

// What exchangeOnce came to: the answer that stands, or the
// 401 a refused refresh left standing, which is the
// session's end.
type Exchanged = {
    readonly kind: 'answered' | 'session-ended';
    readonly response: Response;
};

// A 2xx is open: its message is the head, and its body is
// handed on as fetch gave it, unread. Anything else is read
// whole. A 2xx with no body is no stream at all.
async function streamOf(
    exchanged: Exchanged,
): Promise<HttpStream> {
    const { response } = exchanged;
    if (exchanged.kind === 'session-ended') {
        return {
            kind: 'session-ended',
            message: await messageOf(response),
        };
    }
    if (!response.ok) {
        return {
            kind: 'refused',
            message: await messageOf(response),
        };
    }
    if (response.body === null) {
        throw new HttpMessageError(
            'a stream answer has no body',
        );
    }
    return {
        kind: 'open',
        message: messageAround<void>(response, undefined),
        body: response.body,
    };
}

// A 2xx is the message; anything else throws, its text
// the content's `error`, carrying the message it was
// answered. What a body that is not JSON does stays with
// the retries bullet.
async function answered<T>(
    response: Response,
): Promise<HttpMessage<T>> {
    const message = await messageOf<T>(response);
    if (response.ok) return message;
    const error = message.query('body.error').toText();
    if (response.status === HTTP_UNAUTHORIZED) {
        throw new UnauthorizedError(error, message);
    }
    throw new RequestError(
        `${error} (${response.url})`,
        response.status,
        message,
    );
}

// A collection's answer, one message per part; a 204 is
// none. The boundary is read from the raw line: the
// structured parser would take its leading digit for a
// number. The body is split as Latin-1, one char per
// octet, so a part's content-length counts what it framed.
async function answeredParts<T>(
    response: Response,
): Promise<HttpMessage<T>[]> {
    const type = response.headers.get('content-type');
    const message = await answered(response);
    if (response.status === HTTP_NO_CONTENT) {
        return [];
    }
    if (type === null) {
        throw new HttpMessageError(
            'a collection answer has no content-type',
        );
    }
    return splitParts(
        type,
        Octets.fromBytes(message.body().toBytes()).toLatin1(),
    ).map((part) => HttpMessage.fromWire<T>(part));
}

// The refresh grant answers 401 for every refresh token it
// will not rotate: none, one that fails verification, one
// signed for longer than a session, one revoked, and one
// already rotated (`grantRefresh`, api/authentication.ts).
const REFRESH_REFUSED = HTTP_UNAUTHORIZED;
// The exchange answers 403 where the identity holds no seat
// in the organization asked for (`grantTokenExchange`).
const EXCHANGE_REFUSED = HTTP_FORBIDDEN;

// The access token a token-endpoint answer grants, or null
// where its status is `refused`, the grant's refusal; any
// other failure throws, as `answered` throws it.
async function grantedAccess(
    response: Response,
    refused: number,
): Promise<string | null> {
    if (response.status === refused) {
        await response.body?.cancel();
        return null;
    }
    return authParam(await answered(response), 'access_token');
}

function isCredentialDoor(
    resource: string,
): boolean {
    return resource === 'authentication/authorize'
        || resource === 'authentication/token';
}

function organizationToRestore(
    deadToken: string,
): string | undefined {
    try {
        const principal =
            principalFromToken(deadToken);
        return principal.organization
            ?? principal.organizations?.[0];
    } catch {
        return undefined;
    }
}

function organizationClaim(
    token: string,
): string | undefined {
    try {
        return principalFromToken(token).organization;
    } catch {
        return undefined;
    }
}

function requestHeaders(
    userAgent: string,
    token: string,
    contentType: boolean,
    extra: readonly (readonly [string, string])[]
        | undefined,
): Headers {
    const headers = new Headers();
    headers.set('user-agent', userAgent);
    if (token !== '') {
        headers.set('Authorization', 'Bearer ' + token);
    }
    if (contentType) {
        headers.set('Content-Type', 'application/json');
    }
    if (extra !== undefined) {
        for (const [name, value] of extra) {
            headers.set(name, value);
        }
    }
    return headers;
}

// What the transport's own 401 layer asks of the client
// that binds it: the client's refresh flight and its
// bearer.
export interface TransportClient {
    runSingleFlightRefresh(
        refresh: () => Promise<string | null>,
    ): Promise<string | null>;
    putSessionToken(token: string): void;
    navigateToAuth(): void;
}

// A transport before its client binds it. The client hands
// in its session once, at construction; the facade it gets
// back belongs to that client alone.
export type HttpTransport = (
    client: TransportClient,
) => HttpFacade;

export function createHttpFacade(
    origin: string,
    fetch: typeof globalThis.fetch,
    gitSha: string,
): HttpTransport {
    const userAgent = userAgentOf(gitSha);
    return (client) => {
        // Bound once as a local, then called with no
        // receiver. A property call (`deps.fetch(url)`)
        // hands Chrome's `fetch` a receiver and throws
        // "Illegal invocation" (Review Focus 1).
        const send = fetch;

        function exchange(
            method: string,
            resource: string,
            token: string,
            payload: Record<string, unknown> | undefined,
            extra: readonly (readonly [string, string])[]
                | undefined,
            signal: AbortSignal | undefined,
        ): Promise<Response> {
            return send(origin + '/api/' + resource, {
                method,
                credentials: 'same-origin',
                headers: requestHeaders(
                    userAgent,
                    token,
                    payload !== undefined,
                    extra,
                ),
                ...(payload !== undefined
                    ? { body: JSON.stringify(payload) }
                    : {}),
                ...(signal !== undefined ? { signal } : {}),
            });
        }

        // The refresh and the exchange behind it take no
        // caller's signal: the flight is every waiting
        // request's, so no one of them aborts it. Each
        // answers null for the one status that is its
        // grant's refusal, and throws any other failure, as
        // every verb throws one: a 5xx or a timeout says
        // nothing of the session, and a null would end it,
        // in every tab that joined the flight.
        async function postCookieRefresh(
            operationId: string | undefined,
        ): Promise<string | null> {
            return grantedAccess(await exchange(
                'POST', 'authentication/token', '',
                { grant_type: 'refresh' },
                operationId === undefined
                    ? undefined
                    : [[OPERATION_ID_HEADER, operationId]],
                undefined,
            ), REFRESH_REFUSED);
        }

        async function postOrganizationExchange(
            flat: string,
            organization: string,
            operationId: string | undefined,
        ): Promise<string | null> {
            return grantedAccess(await exchange(
                'POST', 'authentication/token', flat,
                { grant_type: 'token-exchange', organization },
                operationId === undefined
                    ? undefined
                    : [[OPERATION_ID_HEADER, operationId]],
                undefined,
            ), EXCHANGE_REFUSED);
        }

        async function refreshAndScope(
            deadToken: string,
            operationId: string | undefined,
        ): Promise<string | null> {
            const flat = await postCookieRefresh(operationId);
            if (flat === null) return null;
            const organization =
                organizationToRestore(deadToken);
            if (organization === undefined) {
                return flat;
            }
            // A refused exchange leaves the refresh taken:
            // its flat token stands.
            return await postOrganizationExchange(
                flat, organization, operationId,
            ) ?? flat;
        }

        // The single flight may hand back a peer tab's
        // token, scoped to the peer's organization.
        // Exchange it back to the organization the dead
        // token named; a token with no organization claim,
        // or one that cannot be decoded, stands.
        async function scopedLike(
            access: string,
            deadToken: string,
            operationId: string | undefined,
        ): Promise<string | null> {
            const wanted = organizationToRestore(deadToken);
            if (wanted === undefined) {
                return access;
            }
            const held = organizationClaim(access);
            if (held === undefined || held === wanted) {
                return access;
            }
            return await postOrganizationExchange(
                access, wanted, operationId,
            );
        }

        // The one place a 401 is answered with a refresh:
        // one refresh, then one more request, whose answer
        // stands whatever it is. It navigates nowhere: what
        // a refused refresh does is its caller's. `signal`
        // aborts this exchange's own two requests.
        async function exchangeOnce(
            method: string,
            resource: string,
            token: string,
            payload: Record<string, unknown> | undefined,
            extra: readonly (readonly [string, string])[]
                | undefined,
            signal: AbortSignal | undefined,
        ): Promise<Exchanged> {
            const first = await exchange(
                method, resource, token, payload, extra, signal,
            );
            if (first.status !== HTTP_UNAUTHORIZED) {
                return { kind: 'answered', response: first };
            }
            if (isCredentialDoor(resource)) {
                return { kind: 'answered', response: first };
            }
            let operationId: string | undefined;
            if (extra !== undefined) {
                for (const [name, value] of extra) {
                    if (name.toLowerCase()
                        === OPERATION_ID_HEADER) {
                        operationId = value;
                        break;
                    }
                }
            }
            const refreshed =
                await client.runSingleFlightRefresh(
                    () => refreshAndScope(token, operationId),
                );
            if (refreshed === null) {
                return { kind: 'session-ended', response: first };
            }
            const access = await scopedLike(
                refreshed, token, operationId,
            );
            if (access === null) {
                return { kind: 'answered', response: first };
            }
            client.putSessionToken(access);
            // The 401 is replaced here and answered to
            // nobody, so nobody reads it: its body is let
            // go. On every path above it stands, and its
            // caller reads it.
            await first.body?.cancel();
            return {
                kind: 'answered',
                response: await exchange(
                    method, resource, access, payload, extra,
                    signal,
                ),
            };
        }

        // An ordinary request: nothing aborts it, and its
        // refused refresh navigates to sign-in before its
        // 401 is thrown.
        async function exchangeNavigating(
            method: string,
            resource: string,
            token: string,
            payload: Record<string, unknown> | undefined,
            extra: readonly (readonly [string, string])[]
                | undefined,
        ): Promise<Response> {
            const exchanged = await exchangeOnce(
                method, resource, token, payload, extra,
                undefined,
            );
            if (exchanged.kind === 'session-ended') {
                client.navigateToAuth();
            }
            return exchanged.response;
        }

        const facade: HttpFacade = {
            GET: async (resource, token, headerFields) =>
                answered(await exchangeNavigating(
                    'GET', resource, token,
                    undefined, headerFields,
                )),
            GETCollection: async <T>(
                resource: string,
                token: string,
                headerFields?: HeaderFields,
            ): Promise<HttpMessage<T>[]> =>
                answeredParts<T>(await exchangeNavigating(
                    'GET', resource, token,
                    undefined, headerFields,
                )),
            QUERY: async <T>(
                resource: string,
                body: Record<string, unknown>,
                token: string,
                headerFields?: HeaderFields,
            ): Promise<HttpMessage<T>[]> =>
                answeredParts<T>(await exchangeNavigating(
                    'QUERY', resource, token,
                    body, headerFields,
                )),
            PUT: async (resource, payload, token, headerFields) =>
                answered(await exchangeNavigating(
                    'PUT', resource, token,
                    payload, headerFields,
                )),
            PATCH: async (resource, payload, token, headerFields) =>
                answered(await exchangeNavigating(
                    'PATCH', resource, token,
                    payload, headerFields,
                )),
            POST: async (resource, payload, token, headerFields) =>
                answered(await exchangeNavigating(
                    'POST', resource, token,
                    payload, headerFields,
                )),
            DELETE: async (resource, token, headerFields) =>
                answered(await exchangeNavigating(
                    'DELETE', resource, token,
                    undefined, headerFields,
                )),
            POSTUnauthenticated: async (
                resource, payload, headerFields,
            ) => messageOf(await exchange(
                'POST', resource, '', payload, headerFields,
                undefined,
            )),
            GETStream: async (
                resource, token, signal, headerFields,
            ) => streamOf(await exchangeOnce(
                'GET', resource, token, undefined, headerFields,
                signal,
            )),
        };
        return facade;
    };
}
