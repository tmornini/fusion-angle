import { assertEquals, assertStrictEquals } from '@std/assert';
import { join } from '@std/path';
import {
    type ToolAnswer,
    withFailClosedTools,
} from './fixtures/fail-closed-tools.ts';
import {
    anotherDenoRefusal,
    denoVersionLines,
    OTHER_DENO,
} from './fixtures/pinned-deno.ts';
import { writeRenderSession } from './render-stub.ts';

// The scripts that can reach Render hold deno to the
// pinned version as every other script does
// (tests/deno-version-cli.test.ts), and run here only under
// the fail-closed tools. Each case puts a deno of another
// version in place of the tools' own, one that notes each
// call and answers `--version` alone, and a live render
// session in the temp HOME, so a script past the door
// would go on to its first render, curl, or docker call,
// or its first deno program. At the door each is refused
// with the library's message, having asked no tool but the
// clean-tree door's git and no deno but `--version`.

const MS_PER_SEC = 1000;
const SESSION_TTL_SEC = 3600;

// What the stand-in answers anything but `--version`.
const STAND_IN_STATUS = 97;

const SHA = 'a'.repeat(40);

// The clean-tree door's one question (bin/clean-tree-lib),
// answered clean.
const DOOR_ARGV = [
    'git', 'status', '--porcelain', '--untracked-files=normal',
];
const CLEAN_TREE: ToolAnswer = {
    tool: 'git',
    argv: DOOR_ARGV.slice(1),
    status: 0,
    stdout: '',
};

type Gun = {
    readonly script: string;
    readonly args: readonly string[];
    // What the tools record before the door: the clean-tree
    // door's question where the script asks it.
    readonly asked: readonly (readonly string[])[];
};

const GUNS: readonly Gun[] = [
    {
        script: './bin/deploy',
        args: ['--render', 'rnd_stub', '--commit', SHA],
        asked: [DOOR_ARGV],
    },
    {
        script: './bin/render-host-step',
        args: ['rnd_stub', '--commit', SHA],
        asked: [DOOR_ARGV],
    },
    {
        script: './bin/render-rotate-passwords',
        args: ['rnd_stub', '--commit', SHA],
        asked: [DOOR_ARGV],
    },
    {
        script: './bin/postgres-seed',
        args: ['--postgres', 'render', 'rnd_stub', '--mock-data'],
        asked: [],
    },
    {
        script: './bin/postgres-wipe',
        args: ['--postgres', 'render', 'rnd_stub'],
        asked: [],
    },
];

// A deno of VERSION that appends each call's words to LOG.
function standInDeno(version: string, log: string): string {
    return '#!/bin/bash\n'
        + `printf '%s\\n' "$*" >> '${log}'\n`
        + 'if [ "$1" = --version ]; then\n'
        + `    printf '%s' '${denoVersionLines(version)}'\n`
        + '    exit 0\n'
        + 'fi\n'
        + `exit ${STAND_IN_STATUS}\n`;
}

for (const gun of GUNS) {
    Deno.test(`${gun.script} refuses a deno of another version`,
    async () => {
        await withFailClosedTools(async (tools) => {
            const log = join(tools.home, 'deno-calls');
            Deno.writeTextFileSync(
                join(tools.bin, 'deno'),
                standInDeno(OTHER_DENO, log),
                { mode: 0o755 },
            );
            writeRenderSession(
                tools.home,
                String(Math.floor(Date.now() / MS_PER_SEC)
                    + SESSION_TTL_SEC),
            );
            tools.answer([CLEAN_TREE]);
            const result = await tools.run(gun.script, gun.args);
            assertStrictEquals(
                result.stderr, anotherDenoRefusal(OTHER_DENO),
            );
            assertStrictEquals(result.status, 1);
            assertStrictEquals(result.stdout, '');
            assertEquals(tools.argvs(), gun.asked);
            assertStrictEquals(
                Deno.readTextFileSync(log), '--version\n',
            );
        });
    });
}
