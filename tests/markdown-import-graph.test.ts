import { assert, assertEquals } from '@std/assert';
import { fromFileUrl, join, relative } from '@std/path';

// The Markdown library sits behind one adapter: of every
// product source file, in api/, client/, server/, shared/,
// and web-app/, web-app/app/markdown.ts alone names micromark,
// however the specifier is spelled.
const ROOT = fromFileUrl(new URL('..', import.meta.url));
const ADAPTER = 'web-app/app/markdown.ts';
const DIRECTORIES = [
    'api',
    'client',
    'server',
    'shared',
    'web-app',
];
const SPECIFIER = new RegExp(
    String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)`
        + String.raw`(['"\x60])([^'"\x60\n]+)\1`,
    'g',
);

function isComment(source: string, index: number): boolean {
    const lineStart = source.lastIndexOf('\n', index) + 1;
    const lead = source.slice(lineStart, index).trimStart();
    return lead.startsWith('//') || lead.startsWith('*');
}

function typescriptFiles(directory: string): string[] {
    const found: string[] = [];
    for (const entry of Deno.readDirSync(join(ROOT, directory))) {
        const path = directory + '/' + entry.name;
        if (entry.isDirectory) found.push(...typescriptFiles(path));
        else if (entry.name.endsWith('.ts')) found.push(path);
    }
    return found;
}

function namesMicromark(specifier: string): boolean {
    return specifier.includes('micromark');
}

function specifiersOf(file: string): string[] {
    const source = Deno.readTextFileSync(join(ROOT, file));
    return [...source.matchAll(SPECIFIER)]
        .filter((match) => !isComment(source, match.index!))
        .map((match) => match[2]!);
}

Deno.test('only the adapter imports micromark', () => {
    const files = DIRECTORIES.flatMap(typescriptFiles);
    assert(files.includes(ADAPTER));
    const importers = files
        .filter((file) => specifiersOf(file).some(namesMicromark))
        .map((file) => relative(ROOT, join(ROOT, file)))
        .sort();
    assertEquals(importers, [ADAPTER]);
});
