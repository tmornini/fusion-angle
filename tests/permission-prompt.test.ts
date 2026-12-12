import { assert, assertEquals, assertMatch } from '@std/assert';

// Deno asks on a terminal before it refuses a permission a
// scoped grant leaves out, and postgres.js looks up
// PGPASSFILE, which no grant names, each time it reads a
// connection's options. The question stalls a seed, a wipe,
// or a server the operator started, so each program a script
// runs against Postgres under a scoped --allow-env refuses
// without asking. The host step's start command and the
// rotation's are not among them: each runs as a Render job,
// which has no terminal.
const SCRIPTS = ['bin/build', 'bin/develop', 'bin/test-postgres'];

function scopedDenoCommands(path: string): string[] {
    return Deno.readTextFileSync(path)
        .replaceAll('\\\n', '')
        .split('\n')
        .filter((line) =>
            /\bdeno (run|compile)\b/.test(line)
            && line.includes('--allow-env='));
}

for (const path of SCRIPTS) {
    Deno.test(`${path} never prompts for a permission`, () => {
        const commands = scopedDenoCommands(path);
        assert(commands.length > 0, `${path} scopes no grant`);
        for (const command of commands) {
            assertMatch(command, /\s--no-prompt\s/);
        }
    });
}

// A script's lines with each continuation joined.
function joinedLines(path: string): string[] {
    return Deno.readTextFileSync(path)
        .replaceAll('\\\n', '')
        .split('\n');
}

// Every file grant a command line holds, bare or scoped,
// and every grant of all.
function fileGrants(line: string): string[] {
    return line.match(/\s(?:--allow-(?:read|write|all)\S*|-A)(?=\s|$)/g)
        ?.map((grant) => grant.trim()) ?? [];
}

// The compiled binary may touch one directory: fa-outbox,
// which deno resolves against the directory the binary is
// launched from. Boot makes it, examines it (read), and
// writes each message there (write). Any wider grant would
// let a server write wherever its launcher stands.
Deno.test('bin/build may read and write only fa-outbox', () => {
    const compiles = joinedLines('bin/build')
        .filter((line) => /^\s*deno compile\b/.test(line));
    assertEquals(compiles.length, 1);
    assertEquals(fileGrants(compiles[0]!), [
        '--allow-read=fa-outbox',
        '--allow-write=fa-outbox',
    ]);
});

// ./bin/develop's server reads its site and its outbox and
// writes its outbox alone, both named canonically; no
// other command in the script is granted a write.
Deno.test('bin/develop grants write only to its outbox', () => {
    const lines = joinedLines('bin/develop');
    const served = lines.filter((line) =>
        line.includes('server/develop-main.ts')
        && /\bdeno run\b/.test(line));
    assertEquals(served.length, 1);
    assertEquals(fileGrants(served[0]!), [
        '--allow-read="$SITE,$OUTBOX"',
        '--allow-write="$OUTBOX"',
    ]);
    assertEquals(
        lines.filter((line) => /--allow-write|\s-A\b|--allow-all/
            .test(line)).length,
        1,
    );
    assertMatch(
        lines.join('\n'),
        /\n\s*OUTBOX="\$\(cd "\$OUTBOX" && pwd -P\)"\n/,
    );
});
