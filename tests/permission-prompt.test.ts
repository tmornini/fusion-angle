import { assert, assertMatch } from '@std/assert';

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
