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
