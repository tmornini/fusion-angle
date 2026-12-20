import {
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { join } from '@std/path';
import {
    commitAll,
    copyFromCheckout,
    GATE_LIBRARIES,
    type Repository,
    type Run,
    runInReplica,
    searchPath,
    withRepository,
} from './fixtures/script-replica.ts';
import {
    anotherDenoRefusal,
    denoVersionLines,
    OTHER_DENO,
    PINNED_DENO,
} from './fixtures/pinned-deno.ts';

// Every script that runs deno refuses a deno that is not
// the version the Dockerfile pins, with one message from
// one place (bin/deno-version-lib). The real scripts run
// here in a repository of the test's own, beside a
// stand-in `deno` that says what each case has it say and
// notes each call, so "nothing ran" is a file that was
// never made. Every form of ./bin/test, which reads its
// arguments and refuses a dirty tree; ./bin/build, which
// refuses one only where there is a repository;
// ./bin/test-postgres and ./bin/test-browser, which take
// no arguments; and ./bin/develop, which reads its
// arguments and asks nothing of the tree. The scripts
// that can reach Render have their own file
// (tests/deno-version-render-cli.test.ts).
const TEST = './bin/test';
const BUILD = './bin/build';
const TEST_POSTGRES = './bin/test-postgres';
const TEST_BROWSER = './bin/test-browser';
const DEVELOP = './bin/develop';

// The five scripts and every library one of them sources.
const SCRIPTS = [
    'bin/test',
    'bin/build',
    'bin/test-postgres',
    'bin/test-browser',
    'bin/develop',
    'bin/build-lib',
    'bin/compose-lib',
    ...GATE_LIBRARIES,
];

// What the other stand-ins answer: a script that reached
// one cannot go on as if it had done its work.
const STAND_IN_STATUS = 97;

// A version that begins with the pinned one, so a prefix
// is no match.
const CANARY = `${PINNED_DENO}+0123abc`;

const NOT_CLEAN = 'Error: working directory is not clean.';
const NO_PIN = 'Error: the Dockerfile does not name one Deno version.\n';
const NO_VERSION = 'Error: deno on PATH names no version;'
    + ` the Dockerfile pins ${PINNED_DENO}.\n`
    + `Install Deno ${PINNED_DENO} as README.md says,`
    + ' then run this again.\n';

// A stand-in `deno` that notes each call, answers
// `--version` with LINES and STATUS, and anything else
// with 0, so a step past the door runs to its end.
function standInDeno(lines: string, status: number): string {
    return '#!/bin/sh\n'
        + 'echo "deno $*" >> "$CALLS"\n'
        + 'if [ "$1" = --version ]; then\n'
        + `    printf '%s' '${lines}'\n`
        + `    exit ${status}\n`
        + 'fi\n';
}

const PINNED = standInDeno(denoVersionLines(PINNED_DENO), 0);

type Scene = Repository & {
    readonly stubs: string;
    readonly calls: string;
    // A cache root and a ledger nothing has made yet.
    readonly root: string;
    readonly ledger: string;
    // The stand-in `deno` says what TEXT has it say.
    readonly deno: (text: string) => Promise<void>;
    // A run that names the root and the ledger, so a
    // script that got past its doors would leave both.
    readonly run: (
        script: string, ...args: string[]
    ) => Promise<Run>;
    // A run past the doors: the cache and the timer are
    // handed none, so what the step runs is all the calls
    // hold.
    readonly runPast: (
        script: string, ...args: string[]
    ) => Promise<Run>;
};

async function sceneAt(
    repository: Repository,
    body: (scene: Scene) => Promise<void>,
): Promise<void> {
    const stubs = join(repository.dir, 'stubs');
    await Deno.mkdir(stubs);
    for (const program of ['docker', 'chrome']) {
        await Deno.writeTextFile(
            join(stubs, program),
            `#!/bin/sh\necho "${program} $*" >> "$CALLS"\n`
                + `exit ${STAND_IN_STATUS}\n`,
            { mode: 0o755 },
        );
    }
    copyFromCheckout(repository.repo, SCRIPTS);
    const calls = join(repository.dir, 'calls');
    const root = join(repository.dir, 'root');
    const ledger = join(repository.dir, 'tool-durations.jsonl');
    const path = `${stubs}:${searchPath()}`;
    const chrome = join(stubs, 'chrome');
    await body({
        ...repository,
        stubs,
        calls,
        root,
        ledger,
        deno: (text) => Deno.writeTextFile(
            join(stubs, 'deno'), text, { mode: 0o755 },
        ),
        run: (script, ...args) =>
            runInReplica(repository, script, args, {
                PATH: path,
                CALLS: calls,
                FA_CHROME: chrome,
                FA_SHA_RESULT_CACHE_ROOT: root,
                FA_TOOL_DURATIONS_PATH: ledger,
            }),
        runPast: (script, ...args) =>
            runInReplica(repository, script, args, {
                PATH: path,
                CALLS: calls,
                FA_CHROME: chrome,
            }),
    });
}

// A replica with the scripts committed: a clean tree.
function withScene(
    body: (scene: Scene) => Promise<void>,
): Promise<void> {
    return withRepository((repository) =>
        sceneAt(repository, async (scene) => {
            await commitAll(scene.repo, 'The scripts');
            await body(scene);
        })
    );
}

function absent(path: string): void {
    assertThrows(() => Deno.statSync(path), Deno.errors.NotFound);
}

function callsOf(scene: Scene): string[] {
    return Deno.readTextFileSync(scene.calls).trimEnd().split('\n');
}

// Refused at the door: one message, nothing on stdout,
// and nothing run, recorded, or sampled but the question
// the door asks deno.
function assertRefused(
    scene: Scene, run: Run, stderr: string, what: string,
): void {
    assertStrictEquals(run.stderr, stderr, what);
    assertStrictEquals(run.status, 1, what);
    assertStrictEquals(run.stdout, '', what);
    assertEquals(callsOf(scene), ['deno --version'], what);
    absent(scene.root);
    absent(scene.ledger);
}

// The two scripts that compose a stack as their first
// step past the door.
const COMPOSING_RUNS: [string, ...string[]][] = [
    [TEST_POSTGRES],
    [DEVELOP, '18080', '--postgres', 'mock-data'],
];

// One form of each script stands for its script, but
// ./bin/test, which asks in each arm of its own: the next
// case runs every one of its forms.
const REFUSED_RUNS: [string, ...string[]][] = [
    [TEST, 'check'],
    ...COMPOSING_RUNS,
    [TEST_BROWSER],
];

// Every form ./bin/test reads past its help and usage
// errors.
const TEST_FORMS: string[][] = [
    ['memory'], ['check'], ['lint'], ['schema'], ['api-docs'],
    ['postgres'], ['browser'], ['validate'],
    ['validate', '--syntax'], ['validate', 'browser'],
    ['validate', 'postgres'],
];

Deno.test('a deno of another version is refused, naming both',
async () => {
    for (const version of [OTHER_DENO, CANARY]) {
        await withScene(async (scene) => {
            await scene.deno(standInDeno(denoVersionLines(version), 0));
            const out = join(scene.dir, 'out') + '/';
            const runs: [string, ...string[]][] = [
                ...REFUSED_RUNS,
                ...TEST_FORMS.map((form): [string, ...string[]] =>
                    [TEST, ...form]),
                [BUILD, '--no-zip', out],
            ];
            for (const [script, ...args] of runs) {
                const what = `${version}: ${[script, ...args].join(' ')}`;
                assertRefused(
                    scene,
                    await scene.run(script, ...args),
                    anotherDenoRefusal(version),
                    what,
                );
                await Deno.remove(scene.calls);
            }
            absent(out);
        });
    }
});

// A deno that fails, or says no version, is never read
// as the pinned one, whatever else it prints.
Deno.test('a deno that cannot say its version is refused',
async () => {
    const answers: [string, string][] = [
        ['exits non-zero', standInDeno(denoVersionLines(PINNED_DENO), 3)],
        ['prints nothing', standInDeno('', 0)],
        ['prints no version', standInDeno('deno\n', 0)],
        ['is not deno', standInDeno(`node ${PINNED_DENO}\n`, 0)],
    ];
    for (const [what, text] of answers) {
        await withScene(async (scene) => {
            await scene.deno(text);
            for (const [script, ...args] of REFUSED_RUNS) {
                assertRefused(
                    scene,
                    await scene.run(script, ...args),
                    NO_VERSION,
                    `${what}: ${script}`,
                );
                await Deno.remove(scene.calls);
            }
        });
    }
});

// The directory a program stands in on PATH.
function programOnPath(program: string): string {
    for (const dir of searchPath().split(':')) {
        try {
            Deno.statSync(join(dir, program));
            return join(dir, program);
        } catch (error) {
            if (!(error instanceof Deno.errors.NotFound)) {
                throw error;
            }
        }
    }
    throw new Error(`${program} is not on PATH`);
}

// No deno at all: a PATH of the system's own directories
// and git, which the clean-tree door asks first.
Deno.test('a missing deno is refused in the shell\'s words',
async () => {
    await withScene(async (scene) => {
        for (const dir of ['/usr/bin', '/bin']) {
            absent(join(dir, 'deno'));
        }
        await Deno.symlink(programOnPath('git'), join(scene.stubs, 'git'));
        const run = await runInReplica(scene, TEST, ['check'], {
            PATH: `${scene.stubs}:/usr/bin:/bin`,
            CALLS: scene.calls,
            FA_SHA_RESULT_CACHE_ROOT: scene.root,
            FA_TOOL_DURATIONS_PATH: scene.ledger,
        });
        assertStrictEquals(run.status, 1, run.stderr);
        assertStrictEquals(run.stdout, '');
        const lines = run.stderr.split('\n');
        assertMatch(lines[0]!, /deno: command not found$/);
        assertStrictEquals(
            lines.slice(1).join('\n'), NO_VERSION,
        );
        absent(scene.calls);
        absent(scene.root);
        absent(scene.ledger);
    });
});

// The pinned version passes the door, and the script goes
// on to its own first step.
Deno.test('the pinned version passes the door', async () => {
    await withScene(async (scene) => {
        await scene.deno(PINNED);
        const check = await scene.runPast(TEST, 'check');
        assertStrictEquals(check.status, 0, check.stderr);
        assertStrictEquals(check.stderr, '');
        assertEquals(callsOf(scene), [
            'deno --version',
            'deno --version',
            'deno check --frozen api client shared server tests web-app',
        ]);
        for (const [script, ...args] of COMPOSING_RUNS) {
            await Deno.remove(scene.calls);
            const run = await scene.runPast(script, ...args);
            const what = [script, ...args].join(' ');
            assertStrictEquals(run.status, STAND_IN_STATUS, what);
            assertNotMatch(run.stderr, /Error: (deno|the Dockerfile)/, what);
            const [first, second] = callsOf(scene);
            assertStrictEquals(first, 'deno --version', what);
            assertMatch(second!, /^docker compose /, what);
        }
    });
});

// The clean tree stays the first refusal past the
// arguments: a dirty tree is refused before deno is asked.
Deno.test('a dirty tree is refused before deno is asked',
async () => {
    await withScene(async (scene) => {
        await scene.deno(standInDeno(denoVersionLines(OTHER_DENO), 0));
        await Deno.writeTextFile(join(scene.repo, 'scratch'), 'x');
        const out = join(scene.dir, 'out') + '/';
        for (const [script, ...args] of [
            [TEST, 'check'], [TEST_POSTGRES], [BUILD, '--no-zip', out],
        ] as [string, ...string[]][]) {
            const run = await scene.run(script, ...args);
            const what = [script, ...args].join(' ');
            assertStrictEquals(run.status, 1, what);
            assertStrictEquals(
                run.stderr.split('\n')[0], NOT_CLEAN, what,
            );
            absent(scene.calls);
        }
    });
});

// The build asks about the tree only in a repository, and
// about deno everywhere: an image build holds no
// repository, and its deno is the image's own.
Deno.test('the build asks deno where there is no repository',
async () => {
    await withRepository(async (repository) => {
        const plain = join(repository.dir, 'plain');
        await Deno.mkdir(plain);
        await sceneAt({ dir: repository.dir, repo: plain },
        async (scene) => {
            await scene.deno(standInDeno(denoVersionLines(OTHER_DENO), 0));
            const out = join(scene.dir, 'out') + '/';
            assertRefused(
                scene,
                await scene.run(BUILD, '--no-zip', out),
                anotherDenoRefusal(OTHER_DENO),
                'no repository',
            );
            absent(out);
        });
    });
});

// Help and a usage error are about the command line, so a
// script that reads its own arguments answers them with
// any deno, a failing one among them.
Deno.test('help and a usage error answer with any deno',
async () => {
    await withScene(async (scene) => {
        await scene.deno(standInDeno('', STAND_IN_STATUS));
        const helps: [string, ...string[]][] = [
            [TEST, '--help'],
            [TEST, '-h'],
            [BUILD, '--help'],
            [DEVELOP, '--help'],
        ];
        for (const [script, ...args] of helps) {
            const run = await scene.run(script, ...args);
            const what = [script, ...args].join(' ');
            assertStrictEquals(run.status, 0, what);
            assertMatch(run.stdout, /^Usage: /, what);
            assertStrictEquals(run.stderr, '', what);
        }
        const errors: [string, ...string[]][] = [
            [TEST, 'bogus'],
            [TEST, 'validate', 'bogus'],
            [BUILD, '--bogus'],
            [DEVELOP],
            [DEVELOP, '0', '--postgres', 'mock-data'],
        ];
        for (const [script, ...args] of errors) {
            const run = await scene.run(script, ...args);
            const what = [script, ...args].join(' ');
            assertStrictEquals(run.status, 1, what);
            assertMatch(run.stderr, /Usage: /, what);
            assertNotMatch(run.stderr, /Dockerfile|deno on PATH/, what);
        }
        absent(scene.calls);
    });
});

// The pin is every Deno line of the Dockerfile, read as
// Docker reads one: a FROM in any case, past its flags, a
// deno image under any registry, and one with no tag at
// all. They name one version between them, or the script
// is refused before deno is asked, a pinned deno and all.
// An image the door cannot read on its FROM line, named by
// a variable or continued onto the next line, is refused,
// never passed over, and so is one named on any other
// line, a COPY --from among them.
Deno.test('a Dockerfile that names no one version is refused',
async () => {
    const runtime = `FROM denoland/deno:${PINNED_DENO} AS runtime`;
    const dockerfiles: [string, (text: string) => string][] = [
        ['two versions', (text) => text.replace(
            runtime, `FROM denoland/deno:${OTHER_DENO} AS runtime`,
        )],
        ['a lower-case second', (text) => text.replace(
            runtime, `from denoland/deno:${OTHER_DENO} as runtime`,
        )],
        ['a flag before the second', (text) => text.replace(
            runtime,
            `FROM --platform=linux/amd64 denoland/deno:${OTHER_DENO}`
                + ' AS runtime',
        )],
        ['an untagged second', (text) => text.replace(
            runtime, 'FROM denoland/deno AS runtime',
        )],
        ['a second under a registry', (text) => text.replace(
            runtime,
            `FROM docker.io/denoland/deno:${OTHER_DENO} AS runtime`,
        )],
        ['a second named by a variable', (text) =>
            `ARG BASE=denoland/deno:${OTHER_DENO}\n`
                + text.replace(runtime, 'FROM $BASE AS runtime')],
        ['a second continued onto the next line', (text) => text.replace(
            runtime,
            `FROM \\\n    denoland/deno:${OTHER_DENO} AS runtime`,
        )],
        ['a second continued under a backtick escape', (text) =>
            '# escape=`\n' + text.replace(
                runtime,
                `FROM \`\n    denoland/deno:${OTHER_DENO} AS runtime`,
            )],
        ['a deno image copied from, off a FROM line', (text) =>
            text + '\nCOPY --from=denoland/deno:bin-'
                + `${OTHER_DENO} /deno /usr/local/bin/deno\n`],
        ['a deno image copied from, at the pinned version', (text) =>
            text + '\nCOPY --from=denoland/deno:bin-'
                + `${PINNED_DENO} /deno /usr/local/bin/deno\n`],
        ['none', (text) => text.replaceAll(
            `denoland/deno:${PINNED_DENO}`, 'debian:bookworm',
        )],
        ['a tag that is no version', (text) => text.replaceAll(
            `denoland/deno:${PINNED_DENO}`, 'denoland/deno:latest',
        )],
    ];
    for (const [what, edit] of dockerfiles) {
        await withScene(async (scene) => {
            await scene.deno(PINNED);
            const path = join(scene.repo, 'Dockerfile');
            const text = Deno.readTextFileSync(path);
            const edited = edit(text);
            assertEquals(edited === text, false, what);
            Deno.writeTextFileSync(path, edited);
            await commitAll(scene.repo, what);
            const run = await scene.run(TEST, 'check');
            assertStrictEquals(run.stderr, NO_PIN, what);
            assertStrictEquals(run.status, 1, what);
            assertStrictEquals(run.stdout, '', what);
            absent(scene.calls);
            absent(scene.root);
            absent(scene.ledger);
        });
    }
    await withScene(async (scene) => {
        await scene.deno(PINNED);
        await Deno.remove(join(scene.repo, 'Dockerfile'));
        await commitAll(scene.repo, 'No Dockerfile');
        const run = await scene.run(TEST, 'check');
        assertStrictEquals(run.status, 1, 'no Dockerfile');
        assertStrictEquals(
            run.stderr.slice(-NO_PIN.length), NO_PIN, 'no Dockerfile',
        );
        absent(scene.calls);
    });
});

// One rule, one place: the refusals are spelled in the
// library alone.
Deno.test('only the library refuses another deno', () => {
    const scripts: string[] = [];
    for (const entry of Deno.readDirSync('bin')) {
        if (entry.isFile) {
            scripts.push(`bin/${entry.name}`);
        }
    }
    for (const words of [
        'the Dockerfile pins', 'does not name one Deno version',
    ]) {
        assertEquals(
            scripts.filter((path) =>
                Deno.readTextFileSync(path).includes(words)
            ),
            ['bin/deno-version-lib'],
            words,
        );
    }
});

// The documents that name the version name the pinned one:
// README.md's install line and its sentence under it, and
// AGENTS.md's sentence.
Deno.test('the documents name the pinned version', () => {
    const readme = Deno.readTextFileSync('README.md');
    const agents = Deno.readTextFileSync('AGENTS.md');
    const named: [string, string, RegExp][] = [
        ['README.md install', readme, /\bsh -s v(\S+)/g],
        [
            'README.md sentence', readme,
            /^\[Deno\]\(https:\/\/deno\.com\) (\S+) runs /gm,
        ],
        ['AGENTS.md sentence', agents, /^Deno (\S+) runs /gm],
    ];
    for (const [what, text, pattern] of named) {
        const versions = [...text.matchAll(pattern)]
            .map((match) => match[1]);
        assertEquals(versions, [PINNED_DENO], what);
    }
});
