import {
    assert,
    assertEquals,
    assertStringIncludes,
} from '@std/assert';
import { join } from '@std/path';
import { headSha } from './fixtures/head-sha.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';

// Each launcher hands the binary FA_GIT_SHA from its own
// fact. A decoy in the ambient environment proves a
// launcher sets the value rather than passing one along.
const AMBIENT_GIT_SHA = 'f'.repeat(40);

const COMPOSE = Deno.readTextFileSync('compose.yaml');
const DOCKERFILE = Deno.readTextFileSync('Dockerfile');

// A line continuation joins the next line, as Docker and
// bash both join it.
function joined(text: string): string {
    return text.replace(/\\\n/g, '');
}

function indentOf(line: string): number {
    return line.search(/\S/);
}

// A service's raw lines, from its key one indent under
// `services:` to the next such key.
function serviceLines(service: string): string[] {
    const lines = COMPOSE.split('\n');
    const start = lines.indexOf(`    ${service}:`);
    assert(start !== -1, `no ${service} service`);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => /^ {0,4}\S/.test(line));
    return end === -1 ? rest : rest.slice(0, end);
}

// The lines nested under a service's `key:`, trimmed.
function blockOf(service: string, key: string): string[] {
    const lines = serviceLines(service);
    const at = lines.findIndex((line) => line.trim() === `${key}:`);
    assert(at !== -1, `${service} has no ${key}`);
    const indent = indentOf(lines[at]!);
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) =>
        line.trim() !== '' && indentOf(line) <= indent);
    return (end === -1 ? rest : rest.slice(0, end))
        .map((line) => line.trim());
}

// The runtime stage's exec-form CMD, as Docker reads it.
function runtimeCmd(): readonly string[] {
    const runtime = DOCKERFILE.slice(
        DOCKERFILE.indexOf(' AS runtime'),
    );
    const cmd = /^CMD (\[.*\])$/m.exec(joined(runtime));
    assert(cmd !== null, 'the runtime stage has an exec CMD');
    const parsed: unknown = JSON.parse(cmd[1]!);
    assert(
        Array.isArray(parsed)
            && parsed.every((word) => typeof word === 'string'),
        'the CMD is a JSON array of strings',
    );
    return parsed;
}

Deno.test('compose hands FA_GIT_SHA to every binary service',
() => {
    for (const service of ['server', 'seed', 'wipe']) {
        assert(
            blockOf(service, 'environment').includes(
                'FA_GIT_SHA: ${FA_GIT_SHA:?required}',
            ),
            service,
        );
    }
    assertEquals(
        blockOf('server', 'entrypoint'),
        ['- ./render-out/fusion-angle', '- serve'],
    );
});

Deno.test('Render maps its commit at the runtime CMD', () => {
    const runtime = DOCKERFILE.slice(
        DOCKERFILE.indexOf(' AS runtime'),
    );
    assertStringIncludes(
        runtime,
        'export FA_GIT_SHA=\\"$RENDER_GIT_COMMIT\\"',
    );
});

Deno.test('the runtime CMD serves as RENDER_GIT_COMMIT',
async () => {
    const root = await Deno.makeTempDir({
        prefix: 'fusion-render-cmd-',
    });
    try {
        await Deno.mkdir(join(root, 'render-out'));
        await Deno.writeTextFile(
            join(root, 'render-out', 'fusion-angle'),
            '#!/bin/sh\nprintf \'%s %s\\n\' "$FA_GIT_SHA" "$*"\n',
            { mode: 0o755 },
        );
        const [shell, ...args] = runtimeCmd();
        assertEquals(shell, 'sh');
        const output = await new Deno.Command('sh', {
            args,
            cwd: root,
            // This file names ./bin/build, so each shell
            // is handed /dev/null for the result cache's
            // root and for the timer's ledger
            // (tests/sha-result-cache-isolation.test.ts).
            env: {
                RENDER_GIT_COMMIT: TEST_GIT_SHA,
                FA_GIT_SHA: AMBIENT_GIT_SHA,
                FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
                FA_TOOL_DURATIONS_PATH: '/dev/null',
            },
            stdout: 'piped',
            stderr: 'piped',
        }).output();
        const decoder = new TextDecoder();
        assertEquals(
            output.code, 0, decoder.decode(output.stderr),
        );
        assertEquals(
            decoder.decode(output.stdout),
            `${TEST_GIT_SHA} serve\n`,
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('the compiled binary may read FA_GIT_SHA', () => {
    const build = joined(Deno.readTextFileSync('bin/build'));
    const grant = /--allow-env=(\S+)/.exec(build);
    assert(grant !== null, 'bin/build grants env');
    assert(grant[1]!.split(',').includes('FA_GIT_SHA'));
});

Deno.test('mint_compose_env exports HEAD as FA_GIT_SHA',
async () => {
    // The mint makes the stack's outbox under TMPDIR, so
    // the shell is handed a directory this test removes.
    const tmp = await Deno.makeTempDir({ prefix: 'fa-git-sha-' });
    const minted = await new Deno.Command('sh', {
        args: [
            '-c',
            '. ./bin/compose-lib && mint_compose_env 8080'
            + ' && printf %s "$FA_GIT_SHA"',
        ],
        env: {
            FA_GIT_SHA: AMBIENT_GIT_SHA,
            TMPDIR: tmp,
            FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
            FA_TOOL_DURATIONS_PATH: '/dev/null',
        },
        stdout: 'piped',
        stderr: 'null',
    }).output().finally(() => Deno.remove(tmp, { recursive: true }));
    assertEquals(minted.code, 0);
    assertEquals(
        new TextDecoder().decode(minted.stdout),
        headSha(),
    );
});
