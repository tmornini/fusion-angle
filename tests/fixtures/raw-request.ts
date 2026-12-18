// One HTTP/1.1 request written by hand on a socket, for a
// pin of what fetch will not send as given: a method in any
// case or form (fetch writes POST for `post` and refuses
// TRACE), a request target in authority form, or bytes
// without fetch's own Accept-Encoding and decompression.

// An answer as read off the socket: its status, its
// headers, and its body's bytes as sent.
export type RawAnswer = {
    readonly status: number;
    header(name: string): string | null;
    readonly body: Uint8Array;
};

// How long an answer may take to end: far more than a local
// listener needs. A listener answers and then waits for a
// body a request declared and never sent; this bounds that.
const RAW_ANSWER_WAIT_MS = 5_000;

function concatChunks(
    chunks: readonly Uint8Array[],
): Uint8Array {
    let size = 0;
    for (const chunk of chunks) size += chunk.byteLength;
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

function answerOf(bytes: Uint8Array): RawAnswer {
    const splitAt = new TextDecoder().decode(bytes)
        .indexOf('\r\n\r\n');
    if (splitAt === -1) {
        throw new Error('no HTTP header terminator');
    }
    const head = new TextDecoder().decode(
        bytes.slice(0, splitAt),
    );
    const headerLines = head.split('\r\n');
    const status = Number(
        (headerLines[0] ?? '').split(' ')[1],
    );
    const parsedHeaders = new Headers();
    for (const line of headerLines.slice(1)) {
        const colon = line.indexOf(':');
        if (colon === -1) continue;
        parsedHeaders.append(
            line.slice(0, colon).trim(),
            line.slice(colon + 1).trim(),
        );
    }
    return {
        status,
        header: (name) => parsedHeaders.get(name),
        body: bytes.slice(splitAt + 4),
    };
}

// `method` and `target` sent to the listener at `base` as
// given, with `headers` and then `body`, whose length the
// headers must declare. The connection closes once the
// answer is read, or when RAW_ANSWER_WAIT_MS passes first,
// which fails the test.
export async function rawExchange(
    base: string,
    method: string,
    target: string,
    headers: Readonly<Record<string, string>>,
    body: Uint8Array,
): Promise<RawAnswer> {
    const { hostname, host, port } = new URL(base);
    const conn = await Deno.connect({
        hostname,
        port: Number(port),
    });
    let timedOut = false;
    const deadline = setTimeout(() => {
        timedOut = true;
        conn.close();
    }, RAW_ANSWER_WAIT_MS);
    const late = () => new Error(
        method + ' ' + target + ' was not answered within '
            + String(RAW_ANSWER_WAIT_MS) + ' ms',
    );
    try {
        const lines = [
            method + ' ' + target + ' HTTP/1.1',
            'Host: ' + host,
            'Connection: close',
            ...Object.entries(headers).map(
                ([name, value]) => name + ': ' + value,
            ),
        ];
        await conn.write(
            new TextEncoder().encode(
                lines.join('\r\n') + '\r\n\r\n',
            ),
        );
        await conn.write(body);
        const chunks: Uint8Array[] = [];
        const buf = new Uint8Array(8192);
        for (;;) {
            const n = await conn.read(buf);
            if (n === null) break;
            chunks.push(buf.slice(0, n));
        }
        if (timedOut) throw late();
        return answerOf(concatChunks(chunks));
    } catch (error) {
        // The deadline closed the connection under a read or
        // a write: that is the failure to name.
        if (timedOut) throw late();
        throw error;
    } finally {
        clearTimeout(deadline);
        if (!timedOut) conn.close();
    }
}
