// What a test of the Deno version door shares, in a module
// that runs no program, so a file that names a script
// reaching Render may import it
// (tests/fail-closed-spawn.test.ts).

// The Deno version this checkout's Dockerfile pins: every
// `FROM denoland/deno:<tag>` line names it, and a script
// runs only under a `deno` that says it is that version.
export const PINNED_DENO = ((): string => {
    const tags = new Set(
        [...Deno.readTextFileSync('Dockerfile')
            .matchAll(/^FROM denoland\/deno:(\S+)/gm)]
            .map((match) => match[1]!),
    );
    const [tag] = [...tags];
    if (tags.size !== 1 || !/^\d+\.\d+\.\d+$/.test(tag!)) {
        throw new Error('the Dockerfile names no one Deno version');
    }
    return tag!;
})();

// A version that is not the pinned one, and begins with
// it, so a prefix is no match.
export const OTHER_DENO = ((): string => {
    const [major, minor, patch] = PINNED_DENO.split('.').map(Number);
    return `${major}.${minor}.${patch! + 1}`;
})();

// What `deno --version` prints, for a stand-in that says
// it is VERSION.
export function denoVersionLines(version: string): string {
    return `deno ${version} (stable, release, aarch64-apple-darwin)\n`
        + 'v8 15.8.62.23-rusty\n'
        + 'typescript 6.0.3\n';
}

// What bin/deno-version-lib says of a deno that is VERSION.
export function anotherDenoRefusal(version: string): string {
    return `Error: deno on PATH is ${version};`
        + ` the Dockerfile pins ${PINNED_DENO}.\n`
        + `Run deno upgrade --version ${PINNED_DENO},`
        + ' then run this again.\n';
}
