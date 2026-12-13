import type { VisiblePair } from './db.ts';
import type { AttributeSchemaRow } from
    '../shared/record-constraints.ts';
import type { FieldLine } from
    '../shared/http-message/types.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { contentLengthOfLatin1 } from
    '../shared/http-message/framing.ts';
import {
    parseWire,
    serializeWire,
} from '../shared/http-message/wire-codec.ts';
import {
    isRawJson,
    parsePreservingNumbers,
} from '../shared/http-message/json-numbers.ts';
import { compareAscii, sortJsonKeys } from
    '../shared/http-message/canonical.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import { HTTP_OK } from '../shared/http-errors.ts';
import { rolesCanRead } from './attribute-acl.ts';
import { RESPONSE_HEADERS } from './response-header-names.ts';

// A read serves what was stored (spec §6): status 200,
// this transmission's date and request-id, the pair's
// three lines, every other stored line as stored, and
// the body untouched but for the reader's projection or
// join.
// Hoisted credential lines are never spliced back. The
// caller hands it everything; it reads no clock and no row.

export type Transmission = {
    readonly date: string,
    readonly requestId: string,
};

// What the pair's row says about the write (§6).
export type Envelope = {
    readonly responseAt: string, // six-digit zulu
    readonly requesterIdentityId: string,
};

export function envelopeOf(
    pair: VisiblePair,
): Envelope {
    return {
        responseAt: pair.response_at,
        requesterIdentityId: pair.requester_identity_id,
    };
}

// What a reader sees of a body: all of it, an instance's
// values its roles may read by attribute (admin bypass
// included, as rolesCanRead), a work order's event values
// under that same rule, all of it joined with keys the
// selector derived, or only the keys it names, beside the
// keys the selector stamped.
export type Reader =
    | { readonly sees: 'whole' }
    | {
        readonly sees: 'joined',
        // By the stored body's `id`: keys served beside
        // it, derived when served and never stored.
        readonly joined: ReadonlyMap<
            string, Readonly<Record<string, unknown>>
        >,
    }
    | {
        readonly sees: 'keys',
        readonly keys: readonly string[],
        // Keys served beside them, resolved when served and
        // never read from the stored body.
        readonly stamped: Readonly<Record<string, unknown>>,
    }
    | {
        readonly sees: 'values',
        readonly attributesById: ReadonlyMap<
            string, AttributeSchemaRow
        >,
        readonly roles: readonly string[],
    }
    | {
        readonly sees: 'event-values',
        // A bound work order's values, by its record type.
        readonly boundSchemas: ReadonlyMap<
            string, ReadonlyMap<string, AttributeSchemaRow>
        >,
        // A legacy value on an unbound work order: the
        // attributes whose id names one record type only.
        readonly unboundSchema: ReadonlyMap<
            string, AttributeSchemaRow
        >,
        readonly roles: readonly string[],
    };

export function servedResponse(
    stored: string,
    transmission: Transmission,
    envelope: Envelope,
    reader: Reader,
): string {
    const model = parseWire(stored);
    if (model.startLine.kind !== 'response') {
        throw new Error(
            'stored response message has no status line',
        );
    }
    const original = model.body === undefined
        ? undefined
        : model.body.toLatin1();
    const body = original === undefined
        ? undefined
        : projectedBody(original, reader);
    const lengthLine = body !== undefined
        && body !== original
        ? [contentLengthOfLatin1(body)]
        : [];
    // Already in name order, so no sort runs.
    const placed: FieldLine[] = [
        ...lengthLine,
        { name: 'date', value: transmission.date },
        {
            name: RESPONSE_HEADERS.lastModified,
            value: imfFixdate(envelope.responseAt),
        },
        {
            name: RESPONSE_HEADERS.requestId,
            value: transmission.requestId,
        },
        {
            name: 'requester-identity-id',
            value: envelope.requesterIdentityId,
        },
        {
            name: 'response-at',
            value: envelope.responseAt,
        },
    ];
    return serializeWire({
        startLine: {
            kind: 'response',
            version: 'HTTP/1.1',
            status: HTTP_OK,
            reason: '',
        },
        fields: placedLines(model.fields, placed),
        body: body === undefined
            ? undefined
            : Octets.fromLatin1(body),
        trailer: undefined,
    });
}

// One ordered pass over a canonical head block. A placed
// line takes its value where that name stands, or is
// inserted in order when absent; a stored copy of a
// placed name is dropped. Every other line passes
// through. Nothing compares the result afterward.
export function placedLines(
    stored: readonly FieldLine[],
    placed: readonly FieldLine[],
): FieldLine[] {
    const out: FieldLine[] = [];
    let storedAt = 0;
    let placedAt = 0;
    while (
        storedAt < stored.length
        && placedAt < placed.length
    ) {
        const storedLine = stored[storedAt]!;
        const placedLine = placed[placedAt]!;
        const order = compareAscii(
            placedLine.name, storedLine.name,
        );
        if (order < 0) {
            out.push(placedLine);
            placedAt += 1;
        } else if (order === 0) {
            out.push(placedLine);
            placedAt += 1;
            storedAt += 1;
        } else {
            out.push(storedLine);
            storedAt += 1;
        }
    }
    while (storedAt < stored.length) {
        out.push(stored[storedAt]!);
        storedAt += 1;
    }
    while (placedAt < placed.length) {
        out.push(placed[placedAt]!);
        placedAt += 1;
    }
    return out;
}

// The only place a body is transformed (§3). It drops what
// the reader may not see, or joins what the selector
// derived, and nothing else; when it changes nothing it
// returns the octets it was given. A body whose shape the
// projection does not declare is refused, never served
// whole: a guard on hidden values must not fail open.
export function projectedBody(
    body: string,
    reader: Reader,
): string {
    if (reader.sees === 'whole') return body;
    const value = parsePreservingNumbers(
        new TextDecoder().decode(
            Octets.fromLatin1(body).asBytes(),
        ),
    );
    // A number parses to a raw-JSON holder, itself an object.
    if (
        value === null
        || typeof value !== 'object'
        || Array.isArray(value)
        || isRawJson(value)
    ) {
        throw new Error('projected body is not a JSON object');
    }
    const record = value as Record<string, unknown>;
    const kept = reader.sees === 'values'
        ? keptValues(record, reader.attributesById, reader.roles)
        : reader.sees === 'event-values'
            ? keptEventValues(record, reader)
            : reader.sees === 'keys'
                ? keptKeys(record, reader.keys, reader.stamped)
                : joinedKeys(record, reader.joined);
    if (kept === undefined) return body;
    return Octets.fromBytes(new TextEncoder().encode(
        JSON.stringify(sortJsonKeys(kept)),
    )).toLatin1();
}

// The body a GET serves this reader, as a value: a QUERY
// matches on it, so it never matches on what the GET
// hides. A served head is a stored JSON object; one that
// is not is the store's bug, never matched bare.
export function servedBodyOf(
    head: VisiblePair,
    reader: Reader,
): Record<string, unknown> {
    const stored = parseWire(head.response).body;
    if (stored === undefined) {
        throw new Error(
            'served head has no body: '
                + head.path + head.name + ' (' + head.id + ')',
        );
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(
        Octets.fromLatin1(
            projectedBody(stored.toLatin1(), reader),
        ).asBytes(),
    ));
    if (
        value === null
        || typeof value !== 'object'
        || Array.isArray(value)
    ) {
        throw new Error(
            'served head body is not a JSON object: '
                + head.path + head.name + ' (' + head.id + ')',
        );
    }
    return value as Record<string, unknown>;
}

// An instance keeps the values its reader may read.
// undefined: nothing was dropped.
function keptValues(
    record: Record<string, unknown>,
    attributesById: ReadonlyMap<string, AttributeSchemaRow>,
    roles: readonly string[],
): Record<string, unknown> | undefined {
    const values = record['values'];
    if (!Array.isArray(values)) {
        throw new Error(
            'projected instance body has no values array',
        );
    }
    const readable = values.filter((entry) =>
        isReadableValue(entry, attributesById, roles));
    if (readable.length === values.length) return undefined;
    return { ...record, values: readable };
}

// An attribute absent from the schema is unreadable.
function isReadableValue(
    entry: unknown,
    attributesById: ReadonlyMap<string, AttributeSchemaRow>,
    roles: readonly string[],
): boolean {
    const id = (entry as { attribute_id?: unknown })
        .attribute_id;
    const attribute = typeof id === 'string'
        ? attributesById.get(id)
        : undefined;
    return attribute !== undefined
        && rolesCanRead(roles, attribute);
}

const NO_ATTRIBUTES: ReadonlyMap<string, AttributeSchemaRow> =
    new Map();

// A work order's events each carry the values their
// transition set; an event keeps those its reader may
// read, by the instance rule over the record type the
// work order is bound to. undefined: nothing was dropped.
function keptEventValues(
    record: Record<string, unknown>,
    reader: Extract<Reader, { sees: 'event-values' }>,
): Record<string, unknown> | undefined {
    const recordTypeId = record['record_type_id'];
    const attributesById = typeof recordTypeId === 'string'
        ? reader.boundSchemas.get(recordTypeId) ?? NO_ATTRIBUTES
        : reader.unboundSchema;
    const roles = reader.roles;
    const events = record['events'];
    if (!Array.isArray(events)) {
        throw new Error(
            'projected work order body has no events array',
        );
    }
    const kept = events.map((event) => {
        const values = (event as Record<string, unknown>)
            ['field_values'];
        if (!Array.isArray(values)) {
            throw new Error(
                'projected work order event has no'
                + ' field_values array',
            );
        }
        const readable = values.filter((entry) =>
            isReadableValue(entry, attributesById, roles));
        if (readable.length === values.length) return event;
        return {
            ...(event as Record<string, unknown>),
            field_values: readable,
        };
    });
    if (kept.every((event, at) => event === events[at])) {
        return undefined;
    }
    return { ...record, events: kept };
}

// A reader that names keys is served those and nothing
// else of the stored body; a body missing one is the
// store's bug, never served around it. A stamped key is the
// selector's own, so no stored key stands in for it.
function keptKeys(
    record: Record<string, unknown>,
    keys: readonly string[],
    stamped: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
    const kept: Record<string, unknown> = {};
    for (const key of keys) {
        if (!Object.hasOwn(record, key)) {
            throw new Error('projected body lacks ' + key);
        }
        kept[key] = record[key];
    }
    return { ...kept, ...stamped };
}

// A selector that joins promises every body it serves its
// keys; a body it missed is its bug, never served bare.
function joinedKeys(
    record: Record<string, unknown>,
    joined: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
): Record<string, unknown> {
    const id = record['id'];
    if (typeof id !== 'string') {
        throw new Error('joined body has no id');
    }
    const keys = joined.get(id);
    if (keys === undefined) {
        throw new Error('no joined keys for ' + id);
    }
    return { ...record, ...keys };
}

// Our wire to the platform's Response: status, lines, and
// body octets, never decoded to text on the way.
export function responseOfWire(wire: string): Response {
    const model = parseWire(wire);
    if (model.startLine.kind !== 'response') {
        throw new Error('served message has no status line');
    }
    const headers = new Headers();
    for (const field of model.fields) {
        headers.append(field.name, field.value);
    }
    return new Response(
        model.body === undefined
            ? null
            : model.body.asBytes().buffer as ArrayBuffer,
        { status: model.startLine.status, headers },
    );
}
