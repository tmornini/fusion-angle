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

// Deno fetch decompresses gzip and injects Accept-Encoding
// gzip,br, so a pin of sidecar bytes has to speak HTTP/1.1.
export async function rawRequest(
    url: string,
    method: string,
    headers: Record<string, string>,
): Promise<{
    status: number;
    header(name: string): string | null;
    body: Uint8Array;
}> {
    const parsed = new URL(url);
    const conn = await Deno.connect({
        hostname: parsed.hostname,
        port: Number(parsed.port),
    });
    try {
        const lines = [
            method + ' ' + parsed.pathname + ' HTTP/1.1',
            'Host: ' + parsed.host,
            'Connection: close',
        ];
        for (const [name, value] of Object.entries(headers)) {
            lines.push(name + ': ' + value);
        }
        await conn.write(
            new TextEncoder().encode(
                lines.join('\r\n') + '\r\n\r\n',
            ),
        );
        const chunks: Uint8Array[] = [];
        const buf = new Uint8Array(8192);
        for (;;) {
            const n = await conn.read(buf);
            if (n === null) break;
            chunks.push(buf.slice(0, n));
        }
        const bytes = concatChunks(chunks);
        const splitAt = new TextDecoder().decode(bytes)
            .indexOf('\r\n\r\n');
        if (splitAt === -1) {
            throw new Error('no HTTP header terminator');
        }
        const head = new TextDecoder().decode(
            bytes.slice(0, splitAt),
        );
        const body = bytes.slice(splitAt + 4);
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
            body,
        };
    } finally {
        conn.close();
    }
}
