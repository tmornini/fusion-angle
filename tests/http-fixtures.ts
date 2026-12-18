import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { splitParts } from '../shared/http-message/multipart.ts';
import {
    HttpMessageError,
    type FieldLine,
} from '../shared/http-message/types.ts';
import { handleRequest } from '../api/api.ts';
import { messageStore } from '../api/message-store.ts';
import type { DbAdapter } from '../api/db.ts';
import type { InvitationDelivery } from '../shared/types.ts';
import { basicAuthorization } from
    '../api/authentication.ts';
import {
    envelopeOf,
    servedResponse,
    type Reader,
} from '../api/served-response.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import {
    deriveIdentityKindsOf,
    deriveIdentityPiiOf,
} from '../api/derive-identity-spine.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    membershipProfilePathOf,
    PROFILE_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import {
    deliveriesPathOf,
    type ProfileJoin,
} from '../api/invitations-domain.ts';

const BASE = 'http://localhost';

// The pair id a response advertises: its strong ETag,
// unquoted. No ETag → null.
export function pairIdOf(response: Response): string | null {
    const raw = response.headers.get('ETag');
    if (raw === null) return null;
    return raw.length >= 2
        && raw.startsWith('"')
        && raw.endsWith('"')
        ? raw.slice(1, -1)
        : raw;
}

export function setCookieHeader(res: Response): string {
    const cookies = typeof res.headers.getSetCookie
        === 'function'
        ? res.headers.getSetCookie()
        : [];
    if (cookies.length > 0) {
        return cookies.join('\n');
    }
    return res.headers.get('Set-Cookie') ?? '';
}

export function withoutCredentialFields(
    body: Record<string, unknown>,
): {
    readonly body: Record<string, unknown>;
    readonly headers: Record<string, string>;
} {
    const next: Record<string, unknown> = { ...body };
    const headers: Record<string, string> = {};
    if (
        typeof next.username === 'string'
        && typeof next.password === 'string'
    ) {
        headers['authorization'] = basicAuthorization(
            next.username, next.password,
        );
        delete next.username;
        delete next.password;
    }
    if (typeof next.code === 'string') {
        const verifier = typeof next.code_verifier
            === 'string'
            ? next.code_verifier
            : '';
        headers['authorization'] = basicAuthorization(
            next.code, verifier,
        );
        delete next.code;
        delete next.code_verifier;
    }
    if (typeof next.client_assertion === 'string') {
        headers['authorization'] = 'Bearer '
            + next.client_assertion;
        delete next.client_assertion;
    }
    if (
        typeof next.subject_token === 'string'
        && (
            typeof next.actor_token !== 'string'
            || next.actor_token === next.subject_token
        )
    ) {
        headers['authorization'] = 'Bearer '
            + next.subject_token;
        delete next.subject_token;
        delete next.actor_token;
    }
    if (typeof next.refresh_token === 'string') {
        headers['cookie'] = 'refresh_token='
            + next.refresh_token;
        delete next.refresh_token;
    }
    return { body: next, headers };
}

export async function presentedFields(
    response: Response,
): Promise<Record<string, unknown>> {
    const text = await response.text();
    const body: Record<string, unknown> = text === ''
        ? {}
        : JSON.parse(text) as Record<string, unknown>;
    const info = response.headers.get(
        'authentication-info',
    );
    if (info === null) return body;
    const code = /(?:^|\s)code="([^"]*)"/.exec(info);
    const access = /(?:^|\s)access_token="([^"]*)"/
        .exec(info);
    if (code !== null) body.code = code[1];
    if (access !== null) {
        body.access_token = access[1];
    }
    return body;
}

export function refreshTokenFromSetCookie(
    res: Response,
): string {
    const match = /(?:^|[\n,])\s*refresh_token=([^;\n]+)/
        .exec(setCookieHeader(res));
    if (match === null) {
        throw new Error('Set-Cookie missing refresh_token');
    }
    return match[1]!.trim();
}

// In-process tests build Request directly. The gate
// requires operation-id, and a body requires the
// UTF-8 content-length fetch would have set. A
// header the caller already set is left alone.
export function framedRequest(
    input: string | URL,
    init?: RequestInit,
): Request {
    const headers = new Headers(init?.headers);
    const body = init?.body;
    if (
        body !== undefined
        && body !== null
        && !headers.has('content-length')
    ) {
        const length = bodyByteLength(body);
        if (length !== undefined) {
            headers.set('content-length', String(length));
        }
    }
    if (!headers.has('operation-id')) {
        headers.set('operation-id', generateIdentifier());
    }
    return new Request(input, {
        ...init,
        headers,
        ...(body !== undefined ? { body } : {}),
    });
}

function bodyByteLength(body: BodyInit): number | undefined {
    if (typeof body === 'string') {
        return new TextEncoder().encode(body).byteLength;
    }
    if (body instanceof Uint8Array) return body.byteLength;
    if (body instanceof ArrayBuffer) return body.byteLength;
    if (ArrayBuffer.isView(body)) return body.byteLength;
    if (body instanceof Blob) return body.size;
    return undefined;
}

export function apiRequest(input: {
    readonly method: string;
    readonly path: string;
    readonly token?: string;
    readonly body?: unknown;
    readonly operationId?: string;
    readonly headers?: Readonly<Record<string, string>>;
}): Request {
    const headers: Record<string, string> = {
        ...(input.headers ?? {}),
    };
    if (input.token !== undefined) {
        headers['Authorization'] =
            'Bearer ' + input.token;
    }
    let body: string | undefined;
    if (input.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(input.body);
        headers['content-length'] = String(
            new TextEncoder().encode(body).byteLength,
        );
    }
    if (headers['operation-id'] === undefined) {
        headers['operation-id'] =
            input.operationId
            ?? generateIdentifier();
    }
    return new Request(BASE + input.path, {
        method: input.method,
        headers,
        ...(body !== undefined ? { body } : {}),
    });
}

// An accept, decline, or revoke names the invitation head it
// changes; the invitation id ends the request's path.
export async function invitationLatched(
    db: DbAdapter,
    request: Request,
): Promise<Request> {
    const id = new URL(request.url).pathname.split('/').at(-1);
    if (id === undefined) {
        throw new Error('no invitation id in ' + request.url);
    }
    const head = await db.messagePairs.getHeadPair(
        '/invitations/', id,
    );
    if (head === null) {
        throw new Error('no invitation head at ' + id);
    }
    const headers = new Headers(request.headers);
    headers.set('If-Match', '"' + head.id + '"');
    return new Request(request, { headers });
}

export function storedMessageBodyText(
    message: string,
): string {
    const body = HttpMessage.fromWire(message).body();
    return body.exists() ? body.toText() : '';
}

export async function storedPutBodyText(
    db: DbAdapter,
    collection: string,
    id: string,
): Promise<string> {
    const stored = await messageStore(db).getDocumentHead(
        collection, id,
    );
    if (stored === null) {
        throw new Error(
            'no live PUT at ' + collection + id,
        );
    }
    return storedMessageBodyText(stored.response);
}

// A Response as the transport holds it: its status, its
// header lines (set-cookie one line per cookie), and its
// octets. The in-process server applies no content
// coding, so every line is kept.
export async function messageOfResponse(
    response: Response,
): Promise<HttpMessage> {
    const bytes = new Uint8Array(await response.arrayBuffer());
    const fields: FieldLine[] = [];
    response.headers.forEach((value, name) => {
        if (name !== 'set-cookie') fields.push({ name, value });
    });
    for (const value of response.headers.getSetCookie()) {
        fields.push({ name: 'set-cookie', value });
    }
    return HttpMessage.fromModel({
        startLine: {
            kind: 'response', version: 'HTTP/1.1',
            status: response.status, reason: '',
        },
        fields,
        body: bytes.byteLength > 0
            ? Octets.fromBytes(bytes)
            : undefined,
        trailer: undefined,
    });
}

// A collection's parts; a 204 has none.
export async function partsOf<T>(
    response: Response,
): Promise<HttpMessage<T>[]> {
    if (response.status === 204) {
        await response.body?.cancel();
        return [];
    }
    const type = response.headers.get('content-type');
    const message = await messageOfResponse(response);
    if (type === null) {
        throw new HttpMessageError(
            'a collection answer has no content-type',
        );
    }
    return splitParts(
        type, Octets.fromBytes(message.body().toBytes())
            .toLatin1(),
    ).map((part) => HttpMessage.fromWire<T>(part));
}

export async function partBodiesOf<T>(
    response: Response,
): Promise<T[]> {
    return (await partsOf<T>(response))
        .map((part) => part.body().toValue());
}

// Each part is its head's stored response served with
// this transmission's date and request-id and the
// head's three lines (spec §6), in (response_at, id)
// order (§4). The three are asserted by value, not
// only by calling the server again.
export async function assertPartsAreHeads(
    db: DbAdapter,
    parts: readonly HttpMessage[],
    reader: Reader,
): Promise<void> {
    assert(parts.length > 0, 'the collection selects heads');
    const heads = [];
    for (const part of parts) {
        const id = part.query('header.etag').toText()
            .slice(1, -1);
        const head = await db.messagePairs.getById(id);
        heads.push(head);
        assertStrictEquals(
            part.query('header.last-modified').toText(),
            imfFixdate(head.response_at),
        );
        assertStrictEquals(
            part.query('header.response-at').toText(),
            head.response_at,
        );
        assertStrictEquals(
            part.query('header.requester-identity-id')
                .toText(),
            head.requester_identity_id,
        );
        assertStrictEquals(
            part.toWire(),
            servedResponse(head.response, {
                date: part.query('header.date').toText(),
                requestId: part.query('header.request-id')
                    .toText(),
            }, envelopeOf(head), reader),
        );
    }
    const order = [...heads].sort((a, b) =>
        a.response_at < b.response_at ? -1
            : a.response_at > b.response_at ? 1
                : compareIdentifiers(a.id, b.id));
    assertEquals(heads.map((h) => h.id), order.map((h) => h.id));
}

// A document GET and its part are one message but for
// the two lines that name each transmission.
function withoutTransmission(message: HttpMessage): string {
    return message.withFieldDeleted('date')
        .withFieldDeleted('request-id').toWire();
}

export async function assertPartIsDocumentGet(
    db: DbAdapter, token: string, part: HttpMessage, path: string,
): Promise<void> {
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path, token,
    }));
    assertStrictEquals(got.status, 200);
    assertStrictEquals(
        withoutTransmission(await messageOfResponse(got)),
        withoutTransmission(part),
    );
}

// A seat's live profile as stored, its id dropped: the
// head at the profile's own name, never a transition
// beside it. A removed profile, or none, is undefined.
export async function seatProfileOf(
    db: DbAdapter,
    membershipName: string,
): Promise<Record<string, unknown> | undefined> {
    const head = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(membershipName),
        PROFILE_DOCUMENT_NAME,
    );
    if (head === null || head.method === 'DELETE') {
        return undefined;
    }
    const { id: _id, ...profile } = bodyOf(head.response);
    return profile;
}

// The reader an identity read serves with: each identity's
// PII presence, 'held' where its slot is live and 'absent'
// where it was removed or never written.
export async function identityJoinReader(
    db: DbAdapter,
    parts: readonly HttpMessage<{ id: string }>[],
): Promise<Reader> {
    const ids = new Set(
        parts.map((part) => part.body().toValue().id),
    );
    const pii = await deriveIdentityPiiOf(db, ids);
    return {
        sees: 'joined',
        joined: new Map([...ids].map((id) => [
            id, { pii: pii.has(id) ? 'held' : 'absent' },
        ])),
    };
}

// The reader a membership read on the organization nest
// serves with: each seat's identity kind from the identity
// ledger, its PII presence, the live PII address when the
// slot holds one, and
// for a seat of the memberships view (accepted, removed)
// the live name too; an invitation (pending, declined,
// revoked) joins no name (spec decision 7). A pending one
// joins its latest delivery event, when one landed, and a
// seat its profile when the read joins it and the seat has
// one. Every seat's identity has a document; a seat
// without one is the fixture's bug.
export async function membershipJoinReader(
    db: DbAdapter,
    parts: readonly HttpMessage<{
        id: string;
        identity_id: string;
        state: string;
    }>[],
    profileJoin: ProfileJoin,
): Promise<Reader> {
    const ids = new Set(
        parts.map((part) => part.body().toValue().identity_id),
    );
    const kinds = await deriveIdentityKindsOf(db, ids);
    const pii = await deriveIdentityPiiOf(db, ids);
    const joined = new Map<string, Record<string, unknown>>();
    for (const part of parts) {
        const { id, identity_id, state } = part.body().toValue();
        const kind = kinds.get(identity_id);
        if (kind === undefined) {
            throw new Error(
                'no identity document for ' + identity_id,
            );
        }
        const slot = pii.get(identity_id);
        const extra: Record<string, unknown> = {
            identity_kind: kind,
            identity_pii: slot === undefined ? 'absent' : 'held',
        };
        if (slot !== undefined) {
            if (
                slot.name !== ''
                && (state === 'accepted' || state === 'removed')
            ) {
                extra.invitee_name = slot.name;
            }
            if (slot.email !== '') {
                extra.invitee_email = slot.email;
            }
        }
        if (profileJoin === 'joined') {
            const profile = await seatProfileOf(db, id);
            if (profile !== undefined) extra.profile = profile;
        }
        if (state === 'pending') {
            const latest = (await deliveryEventsOf(db, id)).at(-1);
            if (latest !== undefined) {
                extra.latest_delivery = latest;
            }
        }
        joined.set(id, extra);
    }
    return { sees: 'joined', joined };
}

// An invitation's delivery events, in the ledger's
// (response_at, id) order, each as its body holds it:
// { at, outcome } and nothing else.
export async function deliveryEventsOf(
    db: DbAdapter,
    name: string,
): Promise<InvitationDelivery[]> {
    return (await db.messagePairs.getCollectionHeadPairs(
        deliveriesPathOf(name),
    )).map((head) => {
        const body = bodyOf(head.response);
        const { at, outcome } = body;
        if (
            Object.keys(body).length !== 2
            || typeof at !== 'string'
            || (outcome !== 'sent' && outcome !== 'refused'
                && outcome !== 'unreachable')
        ) {
            throw new Error('not a delivery event: ' + head.id);
        }
        return { at, outcome };
    });
}
