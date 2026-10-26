import { assertEquals } from '@std/assert';

// The memory seat is gone. These three modules must not
// exist, and nothing under the live trees may import the
// two module names. docs/ is history and is not walked.
// Existence is asserted first so a red run names the files.
const GONE = [
    'api/backend-memory.ts',
    'api/db-memory.ts',
    'api/backend-buffer-tx.ts',
];
const TREES = [
    'api',
    'server',
    'tests',
    'measurements',
    'web-app',
];
const SPECIFIER = new RegExp(
    String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)`
        + String.raw`(['"])([^'"\n]+)\1`,
    'g',
);

function exists(path: string): boolean {
    try {
        Deno.statSync(path);
        return true;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return false;
        }
        throw error;
    }
}

function isComment(source: string, index: number): boolean {
    const lineStart = source.lastIndexOf('\n', index) + 1;
    const lead = source.slice(lineStart, index).trimStart();
    return lead.startsWith('//') || lead.startsWith('*');
}

function walkFiles(root: string): string[] {
    const files: string[] = [];
    for (const entry of Deno.readDirSync(root)) {
        const path = root + '/' + entry.name;
        if (entry.isDirectory) {
            files.push(...walkFiles(path));
        } else if (entry.isFile) {
            files.push(path);
        }
    }
    return files;
}

function memoryImport(specifier: string): boolean {
    return specifier.includes('db-memory')
        || specifier.includes('backend-memory');
}

function importers(): string[] {
    const hits: string[] = [];
    for (const root of TREES) {
        for (const file of walkFiles(root)) {
            const source = Deno.readTextFileSync(file);
            for (const match of source.matchAll(SPECIFIER)) {
                const index = match.index;
                if (index === undefined) continue;
                if (isComment(source, index)) continue;
                const specifier = match[2];
                if (specifier === undefined) continue;
                if (!memoryImport(specifier)) continue;
                const line = source.slice(0, index)
                    .split('\n').length;
                hits.push(file + ':' + String(line));
            }
        }
    }
    return hits.sort();
}

Deno.test('the memory storage backend is gone', () => {
    const present = GONE.filter((path) => exists(path));
    assertEquals(present, []);
    assertEquals(importers(), []);
});
