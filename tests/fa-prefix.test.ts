import { assertEquals } from '@std/assert';
import { walkSync } from '@std/fs';
import { statementText } from '../api/ledger-statement-sql.ts';

// The fa_ names (shipped): every environment name this repository
// owns starts FA_, every Postgres name it creates starts
// fa_, and every compose project it starts is fa or fa-*.
// The spec is docs/superpowers/specs/fa-prefix-design.md
// (decisions 2 and 7). A name others dictate passes only
// where its edge allows: a PG* name only in an --allow-env
// grant, a Postgres image name only as a key of compose's
// postgres environment. The walk is read from the tree,
// never listed, so a script added tomorrow is covered the
// day it lands.

const OWNED_PREFIX = 'FA_';

// Names others dictate. Adding one is a reviewed change.
const EDGES = {
    postgresImage: [
        'POSTGRES_USER', 'POSTGRES_DB', 'POSTGRES_PASSWORD',
    ],
    render: [
        'RENDER_API_KEY', 'RENDER_GIT_COMMIT',
        'RENDER_GIT_REPO_SLUG',
    ],
    compose: ['COMPOSE_PROJECT_NAME'],
    // IFS is the shell's, which bin/develop sets for read.
    // DENO_JOBS and NO_COLOR are deno's own knobs, and every
    // GIT_ name is git's.
    platform: [
        'HOME', 'PATH', 'TMPDIR', 'TZ', 'DENO_DIR', 'SECONDS',
        'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM',
        'GIT_TERMINAL_PROMPT', 'IFS',
        'DENO_JOBS', 'NO_COLOR', 'GIT_DIR',
        'GIT_CEILING_DIRECTORIES',
    ],
} as const satisfies Record<string, readonly string[]>;

const POSTGRES_JS_GRANT = /^PG[A-Z_]+$/;

const PASSES_ANYWHERE: ReadonlySet<string> = new Set([
    ...EDGES.render, ...EDGES.compose, ...EDGES.platform,
]);
const POSTGRES_IMAGE: ReadonlySet<string> = new Set(
    EDGES.postgresImage,
);

const SHAPES = [
    'denoEnv', 'processEnv', 'requiredEnvBy', 'envReader',
    'envBag', 'export', 'prefix', 'defaultExpansion',
    'bareExpansion', 'grant', 'grantVariable',
    'composeInterpolation', 'composeEnvironment',
    'postgresEnvironment', 'dockerArg',
] as const;
type Shape = typeof SHAPES[number];

interface Hit {
    readonly file: string;
    readonly name: string;
    readonly shape: Shape;
}

const SOURCE_TREES = [
    'api', 'client', 'server', 'shared', 'tests', 'web-app',
];

// An environment name is upper case; a quoted one is a
// literal the shape reads.
const NAME = '([A-Z][A-Z0-9_]*)';
const QUOTED_NAME = `['"]${NAME}['"]`;

function globalPattern(source: string): RegExp {
    return new RegExp(source, 'gm');
}

// Matched against every walked file's text, so the inline
// Deno programs in scripts and compose's healthcheck are
// covered too. A grant's group is a comma list.
const CODE_SHAPES: ReadonlyArray<readonly [Shape, RegExp]> = [
    ['denoEnv', globalPattern(String.raw
        `Deno\.env\.(?:get|set|has|delete)\(\s*${QUOTED_NAME}`)],
    ['processEnv', globalPattern(String.raw
        `process\??\.env\??\.${NAME}|env\??\.\[\s*${QUOTED_NAME}`)],
    ['requiredEnvBy', globalPattern(String.raw
        `requiredEnvBy\(\s*${QUOTED_NAME}`)],
    ['envReader', globalPattern(String.raw
        `\bread\(\s*${QUOTED_NAME}`)],
    ['grant', globalPattern(String.raw
        `--allow-env=["']?([A-Z][A-Z0-9_]*(?:,[A-Z][A-Z0-9_]*)*)`)],
];

// The bag a Deno.Command receives, inline or bound first.
const ENV_BAG = /\benv\s*[:=]\s*\{/g;
const BAG_KEY = globalPattern(String.raw
    `[{,]\s*['"]?${NAME}['"]?\s*:`);

const SHEBANG = /^#!.*\b(?:ba)?sh\b/;
const SOURCE = new RegExp(
    String.raw`(?:^|[;&|]|\bthen|\bdo)[ \t]*(?:\.|source)[ \t]+`
    + String.raw`"?([^"\s;]+)"?`,
    'gm',
);
const ASSIGNMENT = /(?:^|[\s;&|()])([A-Za-z_]\w*)=/gm;
const FOR_NAME = /\bfor[ \t]+([A-Za-z_]\w*)[ \t]+in\b/g;
const READ_NAMES = /\bread(?:[ \t]+-\w+)*((?:[ \t]+[A-Za-z_]\w*)+)/g;
const EXPORTED = /(?:^|[\s;&|()])export((?:[ \t]+[A-Za-z_]\w*(?:=\S*)?)+)/gm;
// Leading assignments on a command line, followed by the
// command they ride into.
const PREFIX = new RegExp(
    String.raw`(?:^|[;&|()])[ \t]*`
    + String.raw`(?:(?:!|if|then|do|else|elif|while|until|env)[ \t]+)*`
    + String.raw`((?:[A-Za-z_]\w*=[^\s;&|()]*[ \t]+)+)`
    + String.raw`(?![A-Za-z_]\w*=)[^\s;&|)]`,
    'gm',
);
const DEFAULT_EXPANSION = /\$\{([A-Za-z_]\w*):?[-?+]/g;
const BARE_EXPANSION = globalPattern(String.raw
    `\$(?:\{${NAME}\}|${NAME}(?![\w{]))`);
const VARIABLE_GRANT = /--allow-env=["']?\$\{?([A-Za-z_]\w*)/g;

const COMPOSE_INTERPOLATION = globalPattern(String.raw`\$\{${NAME}`);
const COMPOSE_SERVICE = /^ {4}([\w-]+):\s*$/;
const COMPOSE_ENVIRONMENT = /^(\s*)environment:\s*$/;
const COMPOSE_KEY = /^\s*([A-Za-z_]\w*):/;
const POSTGRES_SERVICE = 'postgres';
const DOCKER_ARG = globalPattern(String.raw`^ARG[ \t]+${NAME}`);

const HEREDOC = /<<(-?)[ \t]*(['"\\]?)([A-Za-z_]\w*)['"]?/y;

function captures(text: string, pattern: RegExp): string[] {
    return [...text.matchAll(pattern)]
        .map((match) => match[1] ?? match[2] ?? '');
}

function wordsOf(list: string): string[] {
    return list.trim().split(/\s+/)
        .map((word) => word.split('=')[0]!);
}

function hitsOf(
    file: string,
    shape: Shape,
    names: readonly string[],
): Hit[] {
    return names.map((name) => ({ file, name, shape }));
}

// Every root and bin/ file that is not Markdown, then every
// .ts file under the source trees. compose.yaml and the
// Dockerfile sit at the root.
function walkedPaths(): string[] {
    const paths: string[] = [];
    for (const dir of ['.', 'bin']) {
        for (const entry of Deno.readDirSync(dir)) {
            if (!entry.isFile || entry.name.endsWith('.md')) {
                continue;
            }
            paths.push(
                dir === '.' ? entry.name : `bin/${entry.name}`,
            );
        }
    }
    for (const tree of SOURCE_TREES) {
        for (const entry of walkSync(tree, {
            includeDirs: false,
            exts: ['.ts'],
        })) {
            paths.push(entry.path);
        }
    }
    return paths.sort();
}

// A binary file (a null byte) is never decoded as text.
// A backslash-newline joins two lines into one.
function walkedTexts(): ReadonlyMap<string, string> {
    const texts = new Map<string, string>();
    for (const path of walkedPaths()) {
        const bytes = Deno.readFileSync(path);
        if (bytes.includes(0)) {
            continue;
        }
        texts.set(
            path,
            new TextDecoder().decode(bytes).replaceAll('\\\n', ''),
        );
    }
    return texts;
}

function closingBrace(text: string, open: number): number {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') {
            depth += 1;
        } else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) {
                return i + 1;
            }
        }
    }
    return text.length;
}

function envBagNames(text: string): string[] {
    return [...text.matchAll(ENV_BAG)].flatMap((match) => {
        const open = match.index + match[0].length - 1;
        const bag = text.slice(open, closingBrace(text, open));
        return captures(bag, BAG_KEY);
    });
}

function codeHits(file: string, text: string): Hit[] {
    return [
        ...CODE_SHAPES.flatMap(([shape, pattern]) =>
            hitsOf(
                file,
                shape,
                captures(text, pattern)
                    .flatMap((list) => list.split(',')),
            )
        ),
        ...hitsOf(file, 'envBag', envBagNames(text)),
    ];
}

// A shell file as two texts. `reads` keeps every expansion
// where it stands and blanks what the shell never expands:
// comments, single-quoted text, escaped characters, and
// quoted heredoc bodies. `words` keeps command words, with
// each quoted string and substitution flattened to `x` and
// each substitution's own commands on lines of their own.
// A heuristic, not a parser: a `case` pattern's `)` inside
// `$(...)` would close the substitution early, and an
// apostrophe inside "..." nested in `$(...)` would open a
// single quote. Neither occurs in today's scripts.
interface ShellText {
    readonly reads: string;
    readonly words: string;
}

interface Heredoc {
    readonly delimiter: string;
    readonly quoted: boolean;
    readonly tabsStripped: boolean;
}

function blank(text: string): string {
    return text.replace(/[^\n]/g, ' ');
}

function lineEnd(text: string, from: number): number {
    const end = text.indexOf('\n', from);
    return end < 0 ? text.length : end;
}

function quoteEnd(text: string, from: number): number {
    const end = text.indexOf("'", from + 1);
    return end < 0 ? text.length : end + 1;
}

function startsWord(text: string, at: number): boolean {
    return at === 0 || /[\s;&|(]/.test(text[at - 1]!);
}

function heredocAt(text: string, at: number): Heredoc | null {
    if (!text.startsWith('<<', at) || text[at + 2] === '<') {
        return null;
    }
    HEREDOC.lastIndex = at;
    const match = HEREDOC.exec(text);
    if (match === null) {
        return null;
    }
    return {
        delimiter: match[3]!,
        quoted: match[2] !== '',
        tabsStripped: match[1] === '-',
    };
}

function scanHeredocBodies(
    text: string,
    start: number,
    heredocs: readonly Heredoc[],
    reads: string[],
): number {
    let at = start;
    for (const heredoc of heredocs) {
        while (at < text.length) {
            const end = lineEnd(text, at);
            const line = text.slice(at, end);
            const bare = heredoc.tabsStripped
                ? line.replace(/^\t+/, '')
                : line;
            const closes = bare === heredoc.delimiter;
            reads.push(
                closes || heredoc.quoted ? blank(line) : line,
                '\n',
            );
            at = end + 1;
            if (closes) {
                break;
            }
        }
    }
    return at;
}

function scanSubstitution(
    text: string,
    start: number,
    reads: string[],
    words: string[],
): number {
    reads.push('$(');
    const close = scanCommands(text, start + 2, true, reads, words);
    reads.push(')');
    return close + 1;
}

function scanDoubleQuoted(
    text: string,
    start: number,
    reads: string[],
    words: string[],
): number {
    reads.push('"');
    let at = start + 1;
    while (at < text.length && text[at] !== '"') {
        if (text[at] === '\\') {
            reads.push(blank(text.slice(at, at + 2)));
            at += 2;
        } else if (text.startsWith('$(', at)) {
            at = scanSubstitution(text, at, reads, words);
        } else {
            reads.push(text[at]!);
            at += 1;
        }
    }
    reads.push('"');
    return at + 1;
}

// Scan commands from `start` to the end of the text or,
// when `nested`, to the `)` closing a substitution. Return
// where the scan stopped.
function scanCommands(
    text: string,
    start: number,
    nested: boolean,
    reads: string[],
    words: string[],
): number {
    const own: string[] = [];
    const heredocs: Heredoc[] = [];
    let depth = 0;
    let at = start;
    while (at < text.length) {
        const c = text[at]!;
        const heredoc = heredocAt(text, at);
        if (nested && c === ')' && depth === 0) {
            break;
        }
        if (c === '\\') {
            reads.push(blank(text.slice(at, at + 2)));
            own.push('x');
            at += 2;
        } else if (c === "'") {
            const end = quoteEnd(text, at);
            reads.push(blank(text.slice(at, end)));
            own.push('x');
            at = end;
        } else if (c === '"') {
            at = scanDoubleQuoted(text, at, reads, words);
            own.push('x');
        } else if (text.startsWith('$(', at)) {
            at = scanSubstitution(text, at, reads, words);
            own.push('x');
        } else if (text.startsWith('${', at)) {
            const end = closingBrace(text, at + 1);
            reads.push(text.slice(at, end));
            own.push('x');
            at = end;
        } else if (c === '#' && startsWord(text, at)) {
            const end = lineEnd(text, at);
            reads.push(blank(text.slice(at, end)));
            at = end;
        } else if (heredoc !== null) {
            heredocs.push(heredoc);
            HEREDOC.lastIndex = at;
            const operator = HEREDOC.exec(text)![0];
            reads.push(operator);
            own.push('x');
            at += operator.length;
        } else if (c === '\n' && heredocs.length > 0) {
            reads.push('\n');
            own.push('\n');
            at = scanHeredocBodies(text, at + 1, heredocs, reads);
            heredocs.length = 0;
        } else {
            depth += c === '(' ? 1 : c === ')' ? -1 : 0;
            reads.push(c);
            own.push(c);
            at += 1;
        }
    }
    words.push(own.join(''));
    return at;
}

function scanShell(text: string): ShellText {
    const reads: string[] = [];
    const words: string[] = [];
    scanCommands(text, 0, false, reads, words);
    return { reads: reads.join(''), words: words.join('\n') };
}

interface ShellFile extends ShellText {
    readonly sources: readonly string[];
}

// Every sourced library lives in bin/, reached as
// $BIN/x, $ROOT/bin/x, or ./bin/x.
function sourcedPath(spec: string): string {
    return `bin/${spec.split('/').at(-1)}`;
}

// Every shell script, by its shebang, and every file one
// sources, transitively.
function shellFiles(
    texts: ReadonlyMap<string, string>,
): ReadonlyMap<string, ShellFile> {
    const files = new Map<string, ShellFile>();
    const pending = [...texts.entries()]
        .filter(([, text]) => SHEBANG.test(text))
        .map(([path]) => path);
    while (pending.length > 0) {
        const path = pending.pop()!;
        if (files.has(path)) {
            continue;
        }
        const scan = scanShell(texts.get(path)!);
        const sources = captures(scan.reads, SOURCE)
            .map(sourcedPath)
            .filter((source) => texts.has(source));
        files.set(path, { ...scan, sources });
        pending.push(...sources);
    }
    return files;
}

function assignedIn(file: ShellFile): string[] {
    return [
        ...captures(file.words, ASSIGNMENT),
        ...captures(file.words, FOR_NAME),
        ...captures(file.words, READ_NAMES).flatMap(wordsOf),
    ];
}

function unitOf(
    root: string,
    files: ReadonlyMap<string, ShellFile>,
): Set<string> {
    const unit = new Set<string>();
    const pending = [root];
    while (pending.length > 0) {
        const path = pending.pop()!;
        if (!unit.has(path)) {
            unit.add(path);
            pending.push(...files.get(path)!.sources);
        }
    }
    return unit;
}

// A unit is a script plus what it sources, transitively; a
// file that only others source is not its own unit.
function units(
    files: ReadonlyMap<string, ShellFile>,
): Set<string>[] {
    const sourced = new Set(
        [...files.values()].flatMap((file) => file.sources),
    );
    return [...files.keys()]
        .filter((path) => !sourced.has(path))
        .map((root) => unitOf(root, files));
}

// A list grants its own names and those of each list it
// expands ("$LIST,NAME"), so a child's list built on a
// shared one grants both.
function grantedThrough(
    text: string,
    variable: string,
    followed: ReadonlySet<string>,
): string[] {
    const assignment = globalPattern(
        String.raw`(?:^|[\s;&|(])${variable}=`
        + String.raw`("[^"\n]*"|'[^'\n]*'|[^\s;]*)`,
    );
    const seen = new Set([...followed, variable]);
    return captures(text, assignment)
        .flatMap((value) => value.replace(/["']/g, '').split(','))
        .flatMap((item) => {
            const list = /^\$\{?([A-Za-z_]\w*)\}?$/.exec(item);
            if (list !== null) {
                return seen.has(list[1]!)
                    ? []
                    : grantedThrough(text, list[1]!, seen);
            }
            return /^[A-Z][A-Z0-9_]*$/.test(item) ? [item] : [];
        });
}

// A default or bare expansion reads the environment when
// the unit holding it never assigns the name, so a
// library's expansions are judged once per unit.
function expansionHits(
    unit: ReadonlySet<string>,
    files: ReadonlyMap<string, ShellFile>,
): Hit[] {
    const assigned = new Set([...unit].flatMap((path) =>
        assignedIn(files.get(path)!)
    ));
    const unassigned = (names: string[]) =>
        names.filter((name) => !assigned.has(name));
    return [...unit].flatMap((path) => {
        const reads = files.get(path)!.reads;
        return [
            ...hitsOf(path, 'defaultExpansion', unassigned(
                captures(reads, DEFAULT_EXPANSION),
            )),
            ...hitsOf(path, 'bareExpansion', unassigned(
                captures(reads, BARE_EXPANSION),
            )),
        ];
    });
}

function shellHits(
    texts: ReadonlyMap<string, string>,
): Hit[] {
    const files = shellFiles(texts);
    return [
        ...[...files.entries()].flatMap(([path, file]) => {
            const text = texts.get(path)!;
            return [
                ...hitsOf(path, 'export', captures(
                    file.words, EXPORTED,
                ).flatMap(wordsOf)),
                ...hitsOf(path, 'prefix', captures(
                    file.words, PREFIX,
                ).flatMap(wordsOf)),
                ...hitsOf(path, 'grantVariable', captures(
                    text, VARIABLE_GRANT,
                ).flatMap((variable) =>
                    grantedThrough(text, variable, new Set())
                )),
            ];
        }),
        ...units(files).flatMap((unit) =>
            expansionHits(unit, files)
        ),
    ];
}

// compose.yaml's environment keys, each with the service
// it sits under (a key one indent under `services:`).
function composeEnvironmentHits(text: string): Hit[] {
    const hits: Hit[] = [];
    let service = '';
    let environmentIndent = -1;
    for (const line of text.split('\n')) {
        const indent = line.search(/\S/);
        if (indent < 0) {
            continue;
        }
        const key = COMPOSE_KEY.exec(line);
        if (environmentIndent >= 0 && indent > environmentIndent
            && key !== null) {
            hits.push({
                file: 'compose.yaml',
                name: key[1]!,
                shape: service === POSTGRES_SERVICE
                    ? 'postgresEnvironment'
                    : 'composeEnvironment',
            });
            continue;
        }
        environmentIndent = -1;
        service = COMPOSE_SERVICE.exec(line)?.[1] ?? service;
        const environment = COMPOSE_ENVIRONMENT.exec(line);
        if (environment !== null) {
            environmentIndent = environment[1]!.length;
        }
    }
    return hits;
}

function environmentHits(): Hit[] {
    const texts = walkedTexts();
    const compose = texts.get('compose.yaml')!;
    return [
        ...[...texts.entries()].flatMap(([path, text]) =>
            codeHits(path, text)
        ),
        ...shellHits(texts),
        ...hitsOf('compose.yaml', 'composeInterpolation',
            captures(compose, COMPOSE_INTERPOLATION)),
        ...composeEnvironmentHits(compose),
        ...hitsOf('Dockerfile', 'dockerArg',
            captures(texts.get('Dockerfile')!, DOCKER_ARG)),
    ];
}

function passes(hit: Hit): boolean {
    if (hit.name.startsWith(OWNED_PREFIX)
        || PASSES_ANYWHERE.has(hit.name)) {
        return true;
    }
    if (hit.shape === 'grant' || hit.shape === 'grantVariable') {
        return POSTGRES_JS_GRANT.test(hit.name);
    }
    if (hit.shape === 'postgresEnvironment') {
        return POSTGRES_IMAGE.has(hit.name);
    }
    return false;
}

function rendered(hit: Hit): string {
    return `${hit.file}: ${hit.name}`;
}

Deno.test('every environment name is FA_ or an edge', () => {
    const offenders = [...new Set(
        environmentHits()
            .filter((hit) => !passes(hit))
            .map(rendered),
    )].sort();
    assertEquals(offenders, []);
});

// Each pin names a file the walk must reach, so the walk
// cannot silently shrink.
const PINS: readonly Hit[] = [
    {
        shape: 'requiredEnvBy',
        file: 'server/boot.ts',
        name: 'FA_POSTGRES_API_URL',
    },
    {
        shape: 'requiredEnvBy',
        file: 'server/postgres-seed.ts',
        name: 'FA_POSTGRES_OWNER_URL',
    },
    // The three mail names boot requires under every
    // transport. FA_MAIL_API_KEY is read beside them and
    // judged against the transport, never required alone.
    {
        shape: 'requiredEnvBy',
        file: 'server/mail-env.ts',
        name: 'FA_MAIL_TRANSPORT',
    },
    {
        shape: 'requiredEnvBy',
        file: 'server/mail-env.ts',
        name: 'FA_MAIL_FROM',
    },
    {
        shape: 'requiredEnvBy',
        file: 'server/mail-env.ts',
        name: 'FA_PUBLIC_ORIGIN',
    },
    {
        shape: 'processEnv',
        file: 'api/access-token.ts',
        name: 'FA_JWT_HMAC_SIGNING_KEY',
    },
    {
        shape: 'denoEnv',
        file: 'web-app/app/cdp-client.ts',
        name: 'FA_CHROME',
    },
    { shape: 'grant', file: 'compose.yaml', name: 'FA_PORT' },
    {
        shape: 'dockerArg',
        file: 'Dockerfile',
        name: 'FA_COMMIT_LOG_BASE64',
    },
    {
        shape: 'defaultExpansion',
        file: 'bin/develop',
        name: 'FA_DEVELOP_DIR',
    },
    // The compiled binary throws NotCapable on a read its
    // grant misses, and memory tests run --allow-all. One
    // binary holds serve, seed, and wipe, so it is granted
    // both logins; each develop child is granted its own.
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_POSTGRES_API_URL',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_POSTGRES_OWNER_URL',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_POSTGRES_API_URL',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_POSTGRES_OWNER_URL',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_JWT_HMAC_SIGNING_KEY',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_JWT_HMAC_SIGNING_KEY',
    },
    { shape: 'grant', file: 'bin/build', name: 'FA_PORT' },
    { shape: 'grantVariable', file: 'bin/develop', name: 'FA_PORT' },
    // Where a client's address is read has no default, so
    // every supplier names it and every grant lists it.
    {
        shape: 'requiredEnvBy',
        file: 'server/boot.ts',
        name: 'FA_CLIENT_ADDRESS',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_CLIENT_ADDRESS',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_CLIENT_ADDRESS',
    },
    {
        shape: 'export',
        file: 'bin/develop',
        name: 'FA_CLIENT_ADDRESS',
    },
    {
        shape: 'composeEnvironment',
        file: 'compose.yaml',
        name: 'FA_CLIENT_ADDRESS',
    },
    {
        shape: 'envBag',
        file: 'web-app/app/measure.ts',
        name: 'FA_CLIENT_ADDRESS',
    },
    { shape: 'grant', file: 'bin/build', name: 'FA_GIT_SHA' },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_GIT_SHA',
    },
    // Boot reads the seven mail names under every transport,
    // FA_MAIL_API_KEY and the streams among them, so each
    // server is granted all seven: an ungranted read is
    // NotCapable.
    ...['FA_MAIL_TRANSPORT', 'FA_MAIL_API_KEY', 'FA_MAIL_FROM',
        'FA_PUBLIC_ORIGIN', 'FA_MAIL_STREAM_SIGN_UP',
        'FA_MAIL_STREAM_INVITATION',
        'FA_MAIL_STREAM_PASSWORD_RESET',
    ].flatMap((name): Hit[] => [
        { shape: 'grant', file: 'bin/build', name },
        { shape: 'grantVariable', file: 'bin/develop', name },
    ]),
    {
        shape: 'grant',
        file: 'bin/test-postgres',
        name: 'FA_GIT_SHA',
    },
    // The server requires these three with no default, so
    // every supplier names them and every grant lists them.
    {
        shape: 'requiredEnvBy',
        file: 'server/boot.ts',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'requiredEnvBy',
        file: 'server/boot.ts',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'requiredEnvBy',
        file: 'server/boot.ts',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'grant',
        file: 'bin/build',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'grantVariable',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
    {
        shape: 'export',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'export',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'export',
        file: 'bin/develop',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
    {
        shape: 'composeEnvironment',
        file: 'compose.yaml',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'composeEnvironment',
        file: 'compose.yaml',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'composeEnvironment',
        file: 'compose.yaml',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
    {
        shape: 'envBag',
        file: 'web-app/app/measure.ts',
        name: 'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
    },
    {
        shape: 'envBag',
        file: 'web-app/app/measure.ts',
        name: 'FA_NOTIFICATION_STREAMS_PER_PROCESS',
    },
    {
        shape: 'envBag',
        file: 'web-app/app/measure.ts',
        name: 'FA_NOTIFICATION_HEARTBEAT_SECONDS',
    },
];

function sameHit(left: Hit, right: Hit): boolean {
    return left.shape === right.shape
        && left.file === right.file
        && left.name === right.name;
}

Deno.test('every shape finds a known name', () => {
    const hits = environmentHits();
    assertEquals({
        blind: SHAPES.filter((shape) =>
            !hits.some((hit) => hit.shape === shape)
        ),
        missing: PINS
            .filter((pin) => !hits.some((hit) => sameHit(hit, pin)))
            .map((pin) => `${pin.shape} ${rendered(pin)}`),
    }, { blind: [], missing: [] });
});

const POSTGRES_PREFIX = 'fa_';
// public is Postgres's.
const CREATED_NOT_OURS = ['public'];
const DDL = new RegExp(
    String.raw`\bCREATE\s+(?:UNIQUE\s+)?(?:OR\s+REPLACE\s+)?`
    + String.raw`(?:TABLE|INDEX|FUNCTION|VIEW|ROLE|POLICY|SCHEMA`
    + String.raw`|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?`
    + String.raw`([A-Za-z_][\w.]*)`,
    'g',
);
const EVENTS_CHANNEL = 'fa_events';
const NOTIFY = /pg_notify\(\s*'([a-z_]+)'/;

function createdNames(): string[] {
    return ['api', 'server'].flatMap((tree) =>
        [...walkSync(tree, { includeDirs: false, exts: ['.ts'] })]
            .flatMap((entry) => captures(
                Deno.readTextFileSync(entry.path), DDL,
            ))
    );
}

Deno.test('every Postgres name we create is fa_', async () => {
    // Imported by name at run time: the constant's name is
    // part of what this test pins.
    const lock: Readonly<Record<string, unknown>> = await import(
        '../api/advisory-lock.ts'
    );
    const compose = Deno.readTextFileSync('compose.yaml');
    const testPostgres = Deno.readTextFileSync('bin/test-postgres');
    assertEquals({
        strays: createdNames().filter((name) =>
            !name.startsWith(POSTGRES_PREFIX)
            && !CREATED_NOT_OURS.includes(name)
        ),
        channel: lock['FA_EVENTS_CHANNEL'],
        notified: NOTIFY.exec(statementText(1))?.[1],
        login: /^\s+POSTGRES_USER: fa_root$/m.test(compose),
        database: /^\s+POSTGRES_DB: fa_ledger$/m.test(compose),
        testSchema: testPostgres.includes(
            '\n    FA_SCHEMA_NAME="fa_test_',
        ),
    }, {
        strays: [],
        channel: EVENTS_CHANNEL,
        notified: EVENTS_CHANNEL,
        login: true,
        database: true,
        testSchema: true,
    });
});

const COMPOSE_PROJECTS = [
    'fa-develop', 'fa-measure-$$', 'fa-test-postgres-$$',
];
const PROJECT_SETTINGS = [
    /COMPOSE_PROJECT_NAME=["']?([^"'\s;]+)/g,
    /\bcompose[ \t]+-p[ \t]+([^\s;]+)/g,
];

Deno.test('every compose project we start is fa', () => {
    const texts = walkedTexts();
    const projects = [...shellFiles(texts).keys()].flatMap(
        (path) => PROJECT_SETTINGS.flatMap((setting) =>
            captures(texts.get(path)!, setting)
        ),
    );
    assertEquals({
        named: texts.get('compose.yaml')!.startsWith('name: fa\n'),
        projects: [...new Set(projects)].sort(),
    }, {
        named: true,
        projects: COMPOSE_PROJECTS,
    });
});
