import { assertEquals } from '@std/assert';
import { walkSync } from '@std/fs';
import { dirname, join } from '@std/path';

// A script that can reach Render, or the render CLI
// itself, runs only under tests/fixtures/fail-closed-tools.ts,
// whose stubs answer nothing. Anywhere else in tests/ a
// spawn may not name one, its command must be a literal this
// walk reads, and a file that spawns may hold no literal that
// begins with one, so args bound outside the call cannot
// carry one past it. A file spawns when it calls a program
// or imports a module that does: a fixture that spawns runs
// what its caller hands it.

const HELPER = 'tests/fixtures/fail-closed-tools.ts';

// The one file that reaches a Render script outside the
// helper: it runs the real bin/deploy, copied into a
// replica with real git, on a really dirty tree, through
// tests/fixtures/script-replica.ts. Its literals pass only
// while it spawns nothing of its own, and only beside its
// pin that the scene's stand-ins fail and its env is
// cleared.
const EXCEPTION = {
    file: 'tests/clean-tree-cli.test.ts',
    pin: 'the deploy scene reaches no real tool',
} as const;

const REACHES_RENDER_WORD = '(?:deploy|bin/postgres-seed'
    + '|bin/postgres-wipe|bin/render-host-step'
    + '|bin/render-rotate-passwords|render)';

const REACHES_RENDER = new RegExp(
    String.raw`(?:^|[\s'"\x60/(\[,{=;&|])(?:\.\/)?`
    + REACHES_RENDER_WORD
    + String.raw`(?=$|[\s'"\x60)\],;&|])`,
    'm',
);

// Read from the literal's opening quote only, after any
// path (`./`, `../`, `${ROOT}/`), so what follows the word —
// an inner quote, a newline, a concatenation — cannot hide it.
const REACHES_RENDER_LITERAL = new RegExp(
    String.raw`(['"\x60])((?:[^'"\x60\s]*\/)?`
    + REACHES_RENDER_WORD
    + String.raw`)(?=\1|[\s;&|)])`,
    'g',
);

// The pins on which scripts the tree holds: they must name
// each by its path, and they ask git for the tracked files.
const SCRIPT_PINS = 'tests/executable-scripts.test.ts';

// Literals in a spawning file that name a guarded script as
// text, never as a command; each must still be found.
const TEXT_ONLY = [
    {
        file: 'tests/measure-cli.test.ts',
        literal: './bin/postgres-seed',
        why: 'pins the command measure.ts spawns for its'
            + ' local sweep; the test spawns only sh',
    },
    ...[
        'bin/deploy',
        'bin/postgres-seed',
        'bin/postgres-wipe',
        'bin/render-host-step',
        'bin/render-rotate-passwords',
    ].map((literal) => ({
        file: SCRIPT_PINS,
        literal,
        why: 'names a script the timing and place pins list;'
            + ' the test spawns only git, through the replica'
            + ' fixture\'s `git`',
    })),
] as const;

const SPAWN = /\bDeno\.Command\s*\(/g;
const CALLS_A_PROGRAM = new RegExp(SPAWN.source);
const READABLE_COMMAND =
    /^(?:'[^'\\]*'|"[^"\\]*"|Deno\.execPath\(\))$/;
const CHILD_PROCESS = /['"]node:child_process['"]/;
// A static import or re-export, read where a line begins
// with the keyword, so a string that spells one is none.
const IMPORT =
    /^(?:import|export)\b(?:[^;'"]*?\bfrom\s*)?(['"])([^'"]+)\1/gm;

// The walk must reach each, so a moved tree cannot pass
// by walking nothing.
const PINNED = [
    'tests/deploy-cli.test.ts',
    'tests/postgres-gun-cli.test.ts',
    'tests/fixtures/head-sha.ts',
];

type Call = {
    readonly command: string;
    readonly text: string;
};

// The call's text from its open paren to the matching
// close, and its first argument; quoted text is skipped
// so a paren inside a string does not end the call.
function callAt(source: string, open: number): Call {
    let depth = 0;
    let quote = '';
    let commandEnd = -1;
    for (let at = open; at < source.length; at += 1) {
        const char = source[at];
        if (quote !== '') {
            if (char === '\\') {
                at += 1;
            } else if (char === quote) {
                quote = '';
            }
            continue;
        }
        if (char === '\'' || char === '"' || char === '`') {
            quote = char;
        } else if (char === '(' || char === '['
            || char === '{') {
            depth += 1;
        } else if (char === ')' || char === ']'
            || char === '}') {
            depth -= 1;
            if (depth === 0) {
                const end = commandEnd < 0 ? at : commandEnd;
                return {
                    command: source.slice(open + 1, end).trim(),
                    text: source.slice(open, at + 1),
                };
            }
        } else if (char === ',' && depth === 1
            && commandEnd < 0) {
            commandEnd = at;
        }
    }
    throw new Error(`unclosed call at ${open}`);
}

function walkedTests(): string[] {
    return [...walkSync('tests', {
        includeDirs: false,
        exts: ['.ts'],
    })].map((entry) => entry.path).sort();
}

// The tests/ modules PATH imports by a relative path.
function importsOf(path: string, source: string): string[] {
    return [...source.matchAll(IMPORT)]
        .map((match) => match[2] ?? '')
        .filter((specifier) => /^\.\.?\//.test(specifier))
        .map((specifier) => join(dirname(path), specifier));
}

// Every module that calls a program, and every module that
// imports one of those, the helper aside: importing the
// helper is the one sanctioned way to spawn a guarded
// script.
function spawningModules(): Set<string> {
    const sources = new Map(walkedTests()
        .filter((path) => path !== HELPER)
        .map((path) => [path, Deno.readTextFileSync(path)]));
    const spawning = new Set([...sources]
        .filter(([, source]) => CALLS_A_PROGRAM.test(source)
            || CHILD_PROCESS.test(source))
        .map(([path]) => path));
    let grew = true;
    while (grew) {
        grew = false;
        for (const [path, source] of sources) {
            if (!spawning.has(path) && importsOf(path, source)
                .some((module) => spawning.has(module))) {
                spawning.add(path);
                grew = true;
            }
        }
    }
    return spawning;
}

const SPAWNING = spawningModules();

function textOnly(path: string, literal: string): boolean {
    return TEXT_ONLY.some((entry) =>
        entry.file === path && entry.literal === literal);
}

function spawnsOutsideHelper(
    path: string,
    source: string,
): string[] {
    const found = CHILD_PROCESS.test(source)
        ? [`${path}: imports node:child_process`]
        : [];
    const spawns = [...source.matchAll(SPAWN)];
    for (const match of spawns) {
        const open = match.index + match[0].length - 1;
        const call = callAt(source, open);
        if (!READABLE_COMMAND.test(call.command)) {
            found.push(`${path}: computed command`
                + ` ${call.command}`);
        }
        if (REACHES_RENDER.test(call.text)) {
            found.push(`${path}: spawns what reaches Render`);
        }
    }
    const spawnsByImport = importsOf(path, source)
        .some((module) => SPAWNING.has(module));
    const excepted = path === EXCEPTION.file && spawns.length === 0;
    if (spawns.length > 0 || (spawnsByImport && !excepted)) {
        for (const literal of
            source.matchAll(REACHES_RENDER_LITERAL)) {
            const text = literal[2] ?? '';
            if (!textOnly(path, text)) {
                found.push(`${path}: names ${text}`);
            }
        }
    }
    return found;
}

Deno.test('the walk reaches every pinned test file', () => {
    const walked = new Set(walkedTests());
    assertEquals(
        PINNED.filter((path) => !walked.has(path)),
        [],
    );
});

Deno.test('scripts that reach Render spawn only through'
    + ' the fail-closed tools', () => {
    const found = walkedTests()
        .filter((path) => path !== HELPER)
        .flatMap((path) => spawnsOutsideHelper(
            path,
            Deno.readTextFileSync(path),
        ));
    assertEquals(found, []);
});

// Sources the oracle reads as if they stood at SENTINEL.
// A spawn is spelled in two halves, so this file holds no
// spawn of its own for the walk to read.
const SENTINEL = 'tests/sentinel.test.ts';
const SPAWNS = 'new Deno' + '.Command(';
const GUARDED = [
    './bin/deploy',
    './bin/postgres-seed',
    './bin/postgres-wipe',
    './bin/render-host-step',
    './bin/render-rotate-passwords',
    'render',
];

Deno.test('the oracle still flags each spawn it read before',
() => {
    const cases: [string, string[]][] = [
        [
            `${SPAWNS}'./bin/deploy', { args: [] });`,
            [
                `${SENTINEL}: spawns what reaches Render`,
                `${SENTINEL}: names ./bin/deploy`,
            ],
        ],
        [
            `${SPAWNS}program, { args: [] });`,
            [`${SENTINEL}: computed command program`],
        ],
        [
            'import { spawn } from \'node:child_process\';',
            [`${SENTINEL}: imports node:child_process`],
        ],
        [
            'const script = \'./bin/render-host-step\';\n'
                + `${SPAWNS}'/bin/bash', { args: [script] });`,
            [`${SENTINEL}: names ./bin/render-host-step`],
        ],
        [
            'const script = \'./bin/render-rotate-passwords\';\n'
                + `${SPAWNS}'/bin/bash', { args: [script] });`,
            [`${SENTINEL}: names ./bin/render-rotate-passwords`],
        ],
        ['const script = \'./bin/deploy\';', []],
        [
            'import { withFailClosedTools }'
                + ' from \'./fixtures/fail-closed-tools.ts\';\n'
                + 'await run(\'./bin/deploy\', []);',
            [],
        ],
    ];
    for (const [source, flagged] of cases) {
        assertEquals(
            spawnsOutsideHelper(SENTINEL, source), flagged, source,
        );
    }
});

// A fixture that spawns runs what its caller hands it, so
// the caller spawns as surely as if it called the program.
Deno.test('a file that spawns through an imported fixture'
    + ' is a spawner', () => {
    for (const script of GUARDED) {
        const source = 'import { runInReplica }'
            + ' from \'./fixtures/script-replica.ts\';\n'
            + `await runInReplica(repository, '${script}', [], {});`;
        assertEquals(
            spawnsOutsideHelper(SENTINEL, source),
            [`${SENTINEL}: names ${script}`],
            script,
        );
    }
});

// The exception holds only while its scene is pinned, and
// it covers the scene's one spawn, not the file: a second
// run through the replica would take an env of its own
// past the pin.
Deno.test('the one exception keeps its scene pinned', () => {
    const source = Deno.readTextFileSync(EXCEPTION.file);
    assertEquals(
        source.includes(`Deno.test('${EXCEPTION.pin}',`),
        true,
        EXCEPTION.pin,
    );
    assertEquals(
        [...source.matchAll(/\brunInReplica\s*\(/g)].length,
        1,
        `${EXCEPTION.file}: runs through the replica`,
    );
});

Deno.test('every text-only literal is still in its file',
() => {
    assertEquals(
        TEXT_ONLY.filter((entry) => ![
            ...Deno.readTextFileSync(entry.file)
                .matchAll(REACHES_RENDER_LITERAL),
        ].some((literal) => literal[2] === entry.literal))
            .map((entry) => entry.file),
        [],
    );
});

// The script pins' entries stand on what that file can
// spawn: nothing of its own, and git alone through a module
// that spawns. A second name taken from one, the replica's
// runner say, could hand a listed script to a spawn, and
// the entries would read it as text.
Deno.test('the script pins take only git from a module that spawns',
() => {
    const source = Deno.readTextFileSync(SCRIPT_PINS);
    assertEquals(CALLS_A_PROGRAM.test(source), false, 'a spawn');
    assertEquals(CHILD_PROCESS.test(source), false, 'a spawn');
    assertEquals(
        [...source.matchAll(IMPORT)]
            .map((match) => match[0])
            .filter((statement) => importsOf(SCRIPT_PINS, statement)
                .some((module) => SPAWNING.has(module))),
        ['import { git } from \'./fixtures/script-replica.ts\''],
    );
});
