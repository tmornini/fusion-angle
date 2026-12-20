import { assertEquals } from '@std/assert';
import { git } from './fixtures/script-replica.ts';

// The pins on which scripts the tree holds. Each names a
// script by its path, as text, and a file that spawns may
// hold no literal naming a script that can reach Render
// (tests/fail-closed-spawn.test.ts). This file spawns: the
// list of tracked files is git's, asked through the replica
// fixture's `git`, and a fixture's importer spawns as the
// fixture does. So the five such scripts named here are
// that oracle's text-only entries, which stand only while
// this file calls no program of its own and takes `git`
// alone from a module that spawns.

// Every executable git tracks either times its work or is
// named here with its reason. The set is read from git,
// wherever in the tree it finds one, never listed, so a
// script added tomorrow fails this pin until someone
// decides.
const TIMED_SCRIPTS = [
    'bin/build', 'bin/test', 'bin/test-browser', 'bin/test-postgres',
];
const UNTIMED: Record<string, string> = {
    'bin/develop':
        'an edit session ends when the operator ends it',
    'bin/generate-api-documentation':
        './bin/test times its check as ./bin/test api-docs',
    'bin/generate-schema-svg':
        './bin/test times its check as ./bin/test schema',
    'bin/measure':
        'a benchmark whose duration its own flags set',
    'bin/postgres-seed':
        'an operator verb on a database, not a gate',
    'bin/postgres-wipe':
        'an operator verb on a database, not a gate',
    'bin/render-host-step':
        'an operator verb on a host, run once, not a gate',
    'bin/render-rotate-passwords':
        'an operator verb on a host, run by hand, not a gate',
    'bin/serve':
        'a server ends when the operator ends it',
    'bin/worktree-add':
        'it adds a worktree and is done',
    'bin/deploy':
        'its gates are ./bin/test steps; its stand-up is an image'
        + ' build, as long as the layer cache makes it',
};
// What git records for a file a shell can run by name: an
// executable, or a symbolic link, which can stand in for
// one anywhere.
const RUNNABLE_MODES = ['100755', '120000'];

// Every executable and every symbolic link git tracks,
// anywhere in the tree. Tracked, so an editor's stray
// copy is no script; a new script joins the day it is
// added.
async function executableScripts(): Promise<string[]> {
    const listed = await git(
        Deno.cwd(), ['ls-files', '--stage'],
    );
    return listed.trimEnd().split('\n')
        .map((line) => {
            const [stage, path] = line.split('\t');
            return { mode: stage!.split(' ')[0]!, path: path! };
        })
        .filter(({ mode }) => RUNNABLE_MODES.includes(mode))
        .map(({ path }) => path)
        .sort();
}

// A timed call stands as a statement of its own or as the
// command of an ask, after its `--`. A comment that names
// one is no call.
function callsTimed(path: string): boolean {
    const code = Deno.readTextFileSync(path).split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');
    return /(^\s*|-- (\\\n\s+)?)timed ['"]/m.test(code);
}

Deno.test('every executable script is timed or says why not',
async () => {
    const scripts = await executableScripts();
    assertEquals(scripts.filter(callsTimed), TIMED_SCRIPTS);
    assertEquals(
        scripts.filter((path) => !callsTimed(path)),
        Object.keys(UNTIMED).sort(),
    );
});

// Every executable git tracks either calls the door that
// holds deno to the pinned version, bin/deno-version-lib,
// or is named here with its reason, so a script added
// tomorrow fails this pin until someone decides. The call
// is a statement of the script's own, outside every
// function, and the first such call comes before the
// first line outside a function that RUNS_DENO matches:
// deno as a plain command, or replay_or_run, timed,
// bundle_client, or mint_compose_env by name. A script
// that runs deno another way, after exec or if, or only
// through another library function, has no such line,
// and this pin says nothing of its order. A script named
// here names no deno and sources no library that runs
// one. That the door refuses, in each script and in every
// form of ./bin/test, is pinned by running them
// (tests/deno-version-cli.test.ts and
// tests/deno-version-render-cli.test.ts).
const UNPINNED: Record<string, string> = {
    'bin/serve':
        'it execs the compiled binary, whose runtime the build'
        + ' that made it held to the pin',
    'bin/worktree-add': 'it runs git alone',
};

// The lines a script runs as it starts: every line outside
// a function's body, a comment no line.
function topLevelLines(path: string): string[] {
    const lines: string[] = [];
    let inFunction = false;
    for (const line of Deno.readTextFileSync(path).split('\n')) {
        if (inFunction) {
            inFunction = !/^\}/.test(line);
        } else if (/^[A-Za-z_][\w-]*\(\)\s*\{/.test(line)) {
            inFunction = true;
        } else if (!line.trimStart().startsWith('#')) {
            lines.push(line);
        }
    }
    return lines;
}

const DOOR = /^\s*require_pinned_deno$/;
// A line that goes on into the next one, which is then no
// statement of its own.
const CONTINUED = /(\\|&&|\|\|?)\s*$/;
// deno as a command, after any assignments, in a command
// substitution, or at the end of a pipe; or one of the
// libraries' runners.
const RUNS_DENO = new RegExp(
    String.raw`(^\s*([A-Za-z_]+=\S*\s+)*|\$\(|\|\s*)deno\s`
    + String.raw`|\b(replay_or_run|timed|bundle_client`
    + String.raw`|mint_compose_env)\s`,
);
const SOURCES = /^\s*(source|\.)\s/;

// The libraries under bin/ that run deno: each that names
// it, and each that sources one of those.
function denoLibraries(): string[] {
    const libraries = [...Deno.readDirSync('bin')]
        .map((entry) => `bin/${entry.name}`)
        .filter((path) => path.endsWith('-lib'));
    const running = new Set(libraries.filter((path) =>
        /\bdeno\b/.test(codeOf(path))));
    let grew = true;
    while (grew) {
        grew = false;
        for (const path of libraries) {
            if (!running.has(path) && sourcedBy(path)
                .some((library) => running.has(library))) {
                running.add(path);
                grew = true;
            }
        }
    }
    return [...running].sort();
}

// The bin/ files PATH sources, by `$BIN/` or `./bin/`.
function sourcedBy(path: string): string[] {
    return [...codeOf(path).matchAll(
        /^\s*(?:source|\.)\s+["']?(?:\$BIN|\.\/bin)\/([\w-]+)/gm,
    )].map((match) => `bin/${match[1]}`);
}

function codeOf(path: string): string {
    return Deno.readTextFileSync(path).split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');
}

Deno.test('every executable script holds deno to the pin'
    + ' or says why not', async () => {
    const scripts = await executableScripts();
    const doorOf = (path: string): number => {
        const lines = topLevelLines(path);
        return lines.findIndex((line, at) => DOOR.test(line)
            && !CONTINUED.test(lines[at - 1] ?? ''));
    };
    assertEquals(
        scripts.filter((path) => doorOf(path) < 0),
        Object.keys(UNPINNED).sort(),
    );
    for (const path of scripts.filter((path) => doorOf(path) >= 0)) {
        const runs = topLevelLines(path).findIndex((line) =>
            RUNS_DENO.test(line) && !SOURCES.test(line));
        assertEquals(runs < 0 || doorOf(path) < runs, true, path);
    }
    const libraries = denoLibraries();
    // compose-lib names no deno and runs it through the
    // build-lib it sources, so the walk reads sourcing.
    assertEquals(libraries.includes('bin/compose-lib'), true);
    for (const path of Object.keys(UNPINNED)) {
        assertEquals(/\bdeno\b/.test(codeOf(path)), false, path);
        assertEquals(
            sourcedBy(path).filter((library) =>
                libraries.includes(library)),
            [],
            path,
        );
    }
});

// One place for scripts: directly under bin/. None sits
// at the root, where test and deploy once did, none sits
// in a directory of its own, and no symbolic link stands
// in for one anywhere else.
Deno.test('every executable script lives under bin/',
async () => {
    const scripts = await executableScripts();
    assertEquals(
        scripts.filter((path) => !/^bin\/[^/]+$/.test(path)), [],
    );
    assertEquals(
        ['bin/deploy', 'bin/test']
            .filter((path) => !scripts.includes(path)),
        [],
    );
});
