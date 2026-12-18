import {
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { existsSync } from '@std/fs';
import { join } from '@std/path';
import { scratchDirectories } from './fixtures/scratch-directory.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';

type ServeResult = {
    readonly status: number;
    readonly stdout: string;
    readonly stderr: string;
    readonly stamp: string;
};

// Every directory this file makes, for a stand-in or a
// stamp, is one of its own, under the file's
// (tests/fixtures/scratch-directory.ts).
const scratchDirectory = scratchDirectories('fusion-serve-cli-');

function pathWithDockerStub(stamp: string): string {
    const dir = scratchDirectory();
    Deno.writeTextFileSync(
        join(dir, 'docker'),
        '#!/bin/bash\n'
        + `printf x >> "${stamp}"\n`
        + 'exit 99\n',
        { mode: 0o755 },
    );
    // Deno.Command's env MERGES onto the ambient
    // environment (it does not replace it), so only the
    // PATH override needs to be named here.
    return `${dir}:${Deno.env.get('PATH') ?? ''}`;
}

async function runServe(
    args: string[],
    extraEnv: Record<string, string> = {},
): Promise<ServeResult> {
    const stamp = join(scratchDirectory(), 'called');
    // FA_POSTGRES_API_URL and FA_JWT_HMAC_SIGNING_KEY are blanked
    // deliberately: ./bin/test exports the latter ambiently,
    // and a merge (unlike Node's env-replace) would
    // otherwise leak it through.
    // signal only bounds the async output() — the sync
    // outputSync() ignores it and blocks regardless.
    const output = await new Deno.Command('./bin/serve', {
        args,
        signal: AbortSignal.timeout(4000),
        env: {
            PATH: pathWithDockerStub(stamp),
            FA_POSTGRES_API_URL: '',
            FA_JWT_HMAC_SIGNING_KEY: '',
            ...extraEnv,
        },
    }).output();
    const decoder = new TextDecoder();
    return {
        status: output.code,
        stdout: decoder.decode(output.stdout),
        stderr: decoder.decode(output.stderr),
        stamp,
    };
}

Deno.test('serve with no args exits 1 with usage',
async () => {
    const result = await runServe([]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/serve/);
    assertStrictEquals(
        existsSync(result.stamp) &&
            Deno.readTextFileSync(result.stamp)
                .length > 0,
        false,
    );
});

Deno.test('serve missing port exits 1 with usage',
async () => {
    const result = await runServe(['bundle/']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/serve/);
});

Deno.test('serve dir without trailing slash exits 1',
async () => {
    const result = await runServe(['bundle', '8080']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/serve/);
});

Deno.test('serve --help exits 0', async () => {
    const result = await runServe(['--help']);
    assertStrictEquals(result.status, 0);
    assertMatch(result.stdout, /Usage: \.\/bin\/serve/);
});

// The hatch mints no mail env: the operator exports it,
// and --help says what, and the one outbox the binary may
// write, by its canonical path.
Deno.test('serve --help names the mail env to export', async () => {
    const result = await runServe(['--help']);
    assertStrictEquals(result.status, 0);
    for (const name of [
        'FA_MAIL_TRANSPORT', 'FA_MAIL_API_KEY', 'FA_MAIL_FROM',
        'FA_PUBLIC_ORIGIN', 'FA_MAIL_STREAM_SIGN_UP',
        'FA_MAIL_STREAM_INVITATION', 'FA_MAIL_STREAM_PASSWORD_RESET',
    ]) {
        assertStringIncludes(result.stdout, name);
    }
    assertStringIncludes(
        result.stdout, 'outbox:$(cd dir/ && pwd -P)/fa-outbox',
    );
});

// The operator chooses where a client's address is read;
// --help names the variable and both its values.
Deno.test('serve --help names where a client address is read',
async () => {
    const result = await runServe(['--help']);
    assertStrictEquals(result.status, 0);
    for (
        const text of [
            'FA_CLIENT_ADDRESS', 'socket', 'header:cf-connecting-ip',
        ]
    ) {
        assertStringIncludes(result.stdout, text);
    }
});

Deno.test('serve missing FA_POSTGRES_API_URL exits 1',
async () => {
    const result = await runServe(['bundle/', '8080']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /FA_POSTGRES_API_URL/);
});

Deno.test('serve missing JWT exits 1', async () => {
    const result = await runServe(['bundle/', '8080'], {
        FA_POSTGRES_API_URL: 'postgres://fa_root@127.0.0.1/x',
    });
    assertStrictEquals(result.status, 1);
    assertMatch(
        result.stderr,
        /FA_JWT_HMAC_SIGNING_KEY/,
    );
});

Deno.test('serve does not invoke ./build', () => {
    const src = Deno.readTextFileSync('bin/serve');
    assertNotMatch(src, /\.\/build/);
    assertMatch(src, /exec \.\/fusion-angle serve/);
    assertNotMatch(src, /DEFAULT_PORT/);
    assertNotMatch(src, /mktemp/);
});

// Both secrets are set, so serve reaches its build
// record; neither names a real database or key.
const SECRETS = {
    FA_POSTGRES_API_URL: 'postgres://fa_api@127.0.0.1/x',
    FA_JWT_HMAC_SIGNING_KEY: 'serve-cli-signing-key',
};

// A decoy the record must overwrite: serve never reads
// an ambient FA_GIT_SHA.
const AMBIENT_GIT_SHA = 'f'.repeat(40);

const NO_RECORD = /Error: dir\/ holds no build record FA_GIT_SHA/;

// A bundle directory holding a stub executable that
// prints the build it was handed, and the record when
// one is given.
async function withBundle(
    record: string | undefined,
    body: (dir: string) => Promise<void>,
): Promise<void> {
    const dir = await Deno.makeTempDir({
        prefix: 'fusion-serve-bundle-',
    });
    try {
        await Deno.writeTextFile(
            join(dir, 'fusion-angle'),
            '#!/bin/sh\nprintf \'build %s\\n\' "$FA_GIT_SHA"\n'
                + 'printf \'mail [%s] [%s] [%s] [%s]\\n\''
                + ' "${FA_MAIL_TRANSPORT-}" "${FA_MAIL_API_KEY-}"'
                + ' "${FA_MAIL_FROM-}" "${FA_PUBLIC_ORIGIN-}"\n'
                + 'printf \'streams [%s] [%s] [%s]\\n\''
                + ' "${FA_MAIL_STREAM_SIGN_UP-}"'
                + ' "${FA_MAIL_STREAM_INVITATION-}"'
                + ' "${FA_MAIL_STREAM_PASSWORD_RESET-}"\n',
            { mode: 0o755 },
        );
        if (record !== undefined) {
            await Deno.writeTextFile(join(dir, 'FA_GIT_SHA'), record);
        }
        await body(`${dir}/`);
    } finally {
        await Deno.remove(dir, { recursive: true });
    }
}

Deno.test('serve refuses a bundle with no build record',
async () => {
    await withBundle(undefined, async (dir) => {
        const result = await runServe([dir, '8080'], SECRETS);
        assertStrictEquals(result.status, 1);
        assertMatch(result.stderr, NO_RECORD);
        assertNotMatch(result.stdout, /build /);
    });
});

Deno.test('serve refuses a malformed build record', async () => {
    await withBundle('abc\n', async (dir) => {
        const result = await runServe([dir, '8080'], SECRETS);
        assertStrictEquals(result.status, 1);
        assertMatch(result.stderr, NO_RECORD);
        assertNotMatch(result.stdout, /build /);
    });
});

Deno.test('serve exports the recorded build', async () => {
    await withBundle(TEST_GIT_SHA + '\n', async (dir) => {
        const result = await runServe([dir, '8080'], {
            ...SECRETS,
            FA_GIT_SHA: AMBIENT_GIT_SHA,
        });
        assertStrictEquals(result.status, 0);
        assertStringIncludes(
            result.stdout, `build ${TEST_GIT_SHA}\n`,
        );
        assertNotMatch(result.stdout, new RegExp(AMBIENT_GIT_SHA));
    });
});

Deno.test('serve reads a record with no final newline',
async () => {
    await withBundle(TEST_GIT_SHA, async (dir) => {
        const result = await runServe([dir, '8080'], SECRETS);
        assertStrictEquals(result.status, 0);
        assertStringIncludes(
            result.stdout, `build ${TEST_GIT_SHA}\n`,
        );
    });
});

// Whatever the operator exports reaches the binary as it
// was given, and nothing else: serve sets no mail name.
Deno.test('serve hands the mail env to the binary unchanged',
async () => {
    await withBundle(TEST_GIT_SHA + '\n', async (dir) => {
        const exported = await runServe([dir, '8080'], {
            ...SECRETS,
            FA_MAIL_TRANSPORT: 'outbox:/operator/fa-outbox',
            FA_MAIL_API_KEY: '',
            FA_MAIL_FROM: 'operator@example.com',
            FA_PUBLIC_ORIGIN: 'https://operator.example',
            FA_MAIL_STREAM_SIGN_UP: 'sign-up',
            FA_MAIL_STREAM_INVITATION: 'invitation',
            FA_MAIL_STREAM_PASSWORD_RESET: 'password-reset',
        });
        assertStrictEquals(exported.status, 0);
        assertStringIncludes(
            exported.stdout,
            'mail [outbox:/operator/fa-outbox] []'
                + ' [operator@example.com]'
                + ' [https://operator.example]\n',
        );
        assertStringIncludes(
            exported.stdout,
            'streams [sign-up] [invitation] [password-reset]\n',
        );
        const unset = await runServe([dir, '8080'], {
            ...SECRETS,
            FA_MAIL_TRANSPORT: '',
            FA_MAIL_API_KEY: '',
            FA_MAIL_FROM: '',
            FA_PUBLIC_ORIGIN: '',
            FA_MAIL_STREAM_SIGN_UP: '',
            FA_MAIL_STREAM_INVITATION: '',
            FA_MAIL_STREAM_PASSWORD_RESET: '',
        });
        assertStrictEquals(unset.status, 0);
        assertStringIncludes(unset.stdout, 'mail [] [] [] []\n');
        assertStringIncludes(unset.stdout, 'streams [] [] []\n');
    });
});
