import { assert } from '@std/assert';
import { withApiResponseDefaults } from '../../server/http-server.ts';
import {
    MULTIPART_MIXED,
    boundaryOf,
    splitParts,
} from '../../shared/http-message/multipart.ts';
import { Octets } from '../../shared/http-message/octets.ts';

// An answer as a caller receives it, for a pin that two
// answers say the same: its status, each header as served,
// in order, and its body, the parts of a collection each
// such an answer of its own.
export type WholeAnswer = {
    readonly status: number;
    readonly headers: readonly (readonly [string, string])[];
    readonly body: string | readonly WholeAnswer[];
};

// The headers whose value names one transmission or one
// pair and never what was asked: the listener's clock, the
// id it minted for the request, the id the caller gave it,
// and the stored pair's id and stamps. Each value is
// replaced by the header's name; the header itself stays.
export const VARYING_HEADERS: ReadonlySet<string> = new Set([
    'date', 'etag', 'last-modified', 'operation-id',
    'request-id', 'response-at',
]);

const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
const CRLF = '\r\n';
const HEAD_END = CRLF + CRLF;

// The whole answer, as the listener sends it, with each
// varying header's value replaced by its name, a
// collection's boundary by '<boundary>', and every
// occurrence of each key of `named`, in a value or a body,
// by its value: the values a pin knows differ between the
// two answers it compares (an identity's id, an address, a
// stamp the server took). Nothing else is touched: a
// content-length stays, so a substitute must be as long as
// what it stands for on both sides for the two to agree.
export async function wholeAnswerOf(
    response: Response,
    named: ReadonlyMap<string, string>,
): Promise<WholeAnswer> {
    const sent = withApiResponseDefaults(response);
    const requestId = sent.headers.get('request-id');
    assert(requestId !== null && IDENTIFIER.test(requestId));
    const bytes = new Uint8Array(await sent.arrayBuffer());
    const type = sent.headers.get('content-type');
    return wholeOf(
        sent.status,
        [...sent.headers],
        type !== null && isMultipart(type)
            ? Octets.fromBytes(bytes).toLatin1()
            : new TextDecoder().decode(bytes),
        named,
    );
}

// One part of a collection, served as its own response.
function wholePartOf(
    wire: string,
    named: ReadonlyMap<string, string>,
): WholeAnswer {
    const headEnd = wire.indexOf(HEAD_END);
    assert(headEnd >= 0, 'a part has a header section');
    const [startLine, ...lines] = wire.slice(0, headEnd).split(CRLF);
    const status = Number(startLine!.split(' ')[1]);
    return wholeOf(
        status,
        lines.map((line): [string, string] => {
            const colon = line.indexOf(':');
            return [
                line.slice(0, colon).toLowerCase(),
                line.slice(colon + 1).trim(),
            ];
        }),
        wire.slice(headEnd + HEAD_END.length),
        named,
    );
}

function wholeOf(
    status: number,
    fields: readonly (readonly [string, string])[],
    body: string,
    named: ReadonlyMap<string, string>,
): WholeAnswer {
    const type = fields.find(([name]) => name === 'content-type');
    const boundary = type !== undefined && isMultipart(type[1])
        ? boundaryOf(type[1])
        : undefined;
    const replaced = boundary === undefined
        ? named
        : new Map([...named, [boundary, '<boundary>']]);
    return {
        status,
        headers: fields.map(([name, value]) => [
            name,
            VARYING_HEADERS.has(name)
                ? '<' + name + '>'
                : substituted(value, replaced),
        ]),
        body: type === undefined || boundary === undefined
            ? substituted(body, replaced)
            : splitParts(type[1], body).map(
                (part) => wholePartOf(part, named),
            ),
    };
}

function isMultipart(contentType: string): boolean {
    return contentType.toLowerCase().startsWith(MULTIPART_MIXED);
}

// Each key of `named` in `text` replaced by its value, for a
// pin that compares a value an answer was read into.
export function substituted(
    text: string,
    named: ReadonlyMap<string, string>,
): string {
    let out = text;
    for (const [value, name] of named) {
        out = out.replaceAll(value, name);
    }
    return out;
}
