import {
    assertEquals,
    assertMatch,
    assertNotStrictEquals,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { join } from '@std/path';

// The suite's --allow-run names sh and not bash, so the
// library must parse under POSIX sh.
const MINT = '. ./bin/compose-lib && mint_compose_env 8080 && env';

// An openssl that prints its Nth call's number, zero-padded
// to the hex length asked for: two calls never print the
// same secret, so one value minted twice shows as equal.
function opensslStub(counter: string): string {
    return '#!/bin/sh\n'
        + `n=$(($(cat "${counter}") + 1))\n`
        + `echo "$n" > "${counter}"\n`
        + 'printf "%0$(($3 * 2))d\\n" "$n"\n';
}

async function mintedEnvironment(): Promise<Map<string, string>> {
    const dir = await Deno.makeTempDir({
        prefix: 'fa-compose-lib-',
    });
    try {
        const counter = join(dir, 'count');
        await Deno.writeTextFile(counter, '0\n');
        await Deno.writeTextFile(
            join(dir, 'openssl'), opensslStub(counter),
            { mode: 0o755 },
        );
        const output = await new Deno.Command('sh', {
            args: ['-c', MINT],
            clearEnv: true,
            // The mint makes an outbox under TMPDIR, so it
            // goes with this directory.
            env: {
                PATH: `${dir}:${Deno.env.get('PATH') ?? ''}`,
                HOME: dir,
                TMPDIR: dir,
            },
            stdout: 'piped',
            stderr: 'piped',
        }).output();
        const decoder = new TextDecoder();
        assertStrictEquals(
            output.code, 0, decoder.decode(output.stderr),
        );
        return new Map(
            decoder.decode(output.stdout).trimEnd().split('\n')
                .map((line) => {
                    const at = line.indexOf('=');
                    return [line.slice(0, at), line.slice(at + 1)];
                }),
        );
    } finally {
        await Deno.remove(dir, { recursive: true });
    }
}

const LOGINS = [
    { login: 'fa_owner_compose', name: 'OWNER' },
    { login: 'fa_api_compose', name: 'API' },
];

Deno.test('mint_compose_env mints a password per login',
async () => {
    const env = await mintedEnvironment();
    const passwords = [{ name: 'ROOT' }, ...LOGINS].map(({ name }) =>
        env.get(`FA_POSTGRES_${name}_PASSWORD`) ?? '');
    for (const password of passwords) {
        assertMatch(password, /^[0-9a-f]{32}$/);
    }
    assertStrictEquals(new Set(passwords).size, 3);
});

Deno.test('mint_compose_env names each login in its URL',
async () => {
    const env = await mintedEnvironment();
    for (const { login, name } of LOGINS) {
        const password = env.get(`FA_POSTGRES_${name}_PASSWORD`);
        assertNotStrictEquals(password, undefined);
        assertStrictEquals(
            env.get(`FA_POSTGRES_${name}_URL`),
            `postgres://${login}:${password}`
                + '@127.0.0.1:5432/fa_ledger',
        );
    }
});

// The root's URL stays with ./bin/test postgres.
Deno.test('mint_compose_env exports no root URL',
async () => {
    const env = await mintedEnvironment();
    assertEquals(env.get('FA_POSTGRES_ROOT_URL'), undefined);
});

// A docker that records its argv and stdin, so the login's
// command and heredoc are read without a database.
Deno.test('compose_api_login pipes a password-free heredoc',
async () => {
    const dir = await Deno.makeTempDir({
        prefix: 'fa-compose-lib-',
    });
    try {
        const argv = join(dir, 'argv');
        const stdin = join(dir, 'stdin');
        await Deno.writeTextFile(
            join(dir, 'docker'),
            '#!/bin/sh\n'
                + `echo "$@" > "${argv}"\n`
                + `cat > "${stdin}"\n`,
            { mode: 0o755 },
        );
        const secret = 'api-secret-value';
        const output = await new Deno.Command('sh', {
            args: [
                '-c',
                '. ./bin/compose-lib && compose_api_login',
            ],
            clearEnv: true,
            env: {
                PATH: `${dir}:${Deno.env.get('PATH') ?? ''}`,
                HOME: dir,
                FA_POSTGRES_API_PASSWORD: secret,
            },
            stdout: 'piped',
            stderr: 'piped',
        }).output();
        assertStrictEquals(
            output.code, 0,
            new TextDecoder().decode(output.stderr),
        );
        assertStrictEquals(
            (await Deno.readTextFile(argv)).trim(),
            'compose exec -T -e FA_POSTGRES_API_PASSWORD '
                + 'postgres psql -v ON_ERROR_STOP=1 '
                + '-U fa_owner_compose -d fa_ledger',
        );
        const sql = await Deno.readTextFile(stdin);
        assertStringIncludes(
            sql, '\\getenv api_pw FA_POSTGRES_API_PASSWORD',
        );
        assertStringIncludes(sql, 'IN ROLE fa_api');
        assertEquals(sql.includes(secret), false);
    } finally {
        await Deno.remove(dir, { recursive: true });
    }
});

// The stack's outbox: a directory of the host's that
// compose mounts where the server may write. The image's
// user, another uid, makes and removes files there, and
// only the host's user may list it, so it is 0733; it is
// named canonically, since the server is granted no other
// spelling of it.
const OUTBOX_MODE = 0o733;
const PERMISSION_BITS = 0o777;

type ShellRun = { readonly code: number; readonly stdout: string };

// A POSIX sh in a directory of the test's own, with docker
// stubbed to succeed and that directory as TMPDIR.
async function shellIn(
    dir: string,
    script: string,
    env: Readonly<Record<string, string>> = {},
): Promise<ShellRun> {
    await Deno.writeTextFile(
        join(dir, 'docker'), '#!/bin/sh\nexit 0\n', { mode: 0o755 },
    );
    const output = await new Deno.Command('sh', {
        args: ['-c', script],
        clearEnv: true,
        env: {
            PATH: `${dir}:${Deno.env.get('PATH') ?? ''}`,
            HOME: dir,
            TMPDIR: dir,
            ...env,
        },
        stdout: 'piped',
        stderr: 'piped',
    }).output();
    const decoder = new TextDecoder();
    assertStrictEquals(output.code, 0, decoder.decode(output.stderr));
    return { code: output.code, stdout: decoder.decode(output.stdout) };
}

async function withScratch(
    body: (dir: string) => Promise<void>,
): Promise<void> {
    const dir = await Deno.makeTempDir({ prefix: 'fa-compose-lib-' });
    try {
        await body(dir);
    } finally {
        await Deno.remove(dir, { recursive: true });
    }
}

function exists(path: string): boolean {
    try {
        Deno.lstatSync(path);
        return true;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) return false;
        throw error;
    }
}

Deno.test('mint_compose_env mints the mail env and its outbox',
async () => {
    await withScratch(async (dir) => {
        const run = await shellIn(dir, MINT, {
            FA_MAIL_OUTBOX_DIRECTORY: '/ambient',
            FA_MAIL_FROM: 'ambient@example.com',
            FA_PUBLIC_ORIGIN: 'https://ambient.example',
        });
        const env = new Map(run.stdout.trimEnd().split('\n')
            .map((line) => {
                const at = line.indexOf('=');
                return [line.slice(0, at), line.slice(at + 1)];
            }));
        const outbox = env.get('FA_MAIL_OUTBOX_DIRECTORY') ?? '';
        assertStrictEquals(outbox, Deno.realPathSync(outbox));
        assertMatch(
            outbox,
            new RegExp(`^${Deno.realPathSync(dir)}/fusion-outbox\\.`),
        );
        const found = Deno.lstatSync(outbox);
        assertStrictEquals(found.isDirectory, true);
        assertStrictEquals(
            (found.mode ?? 0) & PERMISSION_BITS, OUTBOX_MODE,
        );
        assertEquals(Array.from(Deno.readDirSync(outbox)), []);
        assertStrictEquals(env.get('FA_MAIL_FROM'), 'walk@localhost');
        assertStrictEquals(
            env.get('FA_PUBLIC_ORIGIN'), 'http://localhost:8080',
        );
        // The key and the streams are the provider's, never
        // a local stack's: its outbox refuses them.
        assertStrictEquals(env.get('FA_MAIL_API_KEY'), undefined);
        assertStrictEquals(env.get('FA_MAIL_TRANSPORT'), undefined);
        for (const name of [
            'FA_MAIL_STREAM_SIGN_UP',
            'FA_MAIL_STREAM_INVITATION',
            'FA_MAIL_STREAM_PASSWORD_RESET',
        ]) {
            assertStrictEquals(env.get(name), undefined);
        }
    });
});

// The outbox holds live links, so the teardown every
// compose script traps removes it, once the stack that
// writes there is down.
Deno.test('compose_down_once removes the outbox it minted',
async () => {
    await withScratch(async (dir) => {
        const run = await shellIn(
            dir,
            '. ./bin/compose-lib && mint_compose_env 8080'
                + ' && touch "$FA_MAIL_OUTBOX_DIRECTORY/mail.txt"'
                + ' && compose_down_once'
                + ' && printf %s "$FA_MAIL_OUTBOX_DIRECTORY"',
        );
        assertMatch(run.stdout, /\/fusion-outbox\./);
        assertStrictEquals(exists(run.stdout), false);
    });
});

// Only what this shell minted is removed: an outbox named
// by the environment alone is the operator's.
Deno.test('compose_down_once leaves an outbox it did not mint',
async () => {
    await withScratch(async (dir) => {
        const outbox = join(dir, 'operator-outbox');
        await Deno.mkdir(outbox);
        await shellIn(
            dir,
            '. ./bin/compose-lib && compose_down_once',
            { FA_MAIL_OUTBOX_DIRECTORY: outbox },
        );
        assertStrictEquals(exists(outbox), true);
    });
});

// compose.yaml's server service, from its key to the next
// service's.
function serverService(): string {
    const compose = Deno.readTextFileSync('compose.yaml');
    const start = compose.indexOf('\n    server:\n');
    const end = compose.indexOf('\n    seed:\n');
    assertNotStrictEquals(start, -1);
    assertNotStrictEquals(end, -1);
    return compose.slice(start, end);
}

// Compose's server is the compiled binary launched from
// the image's /srv, so its one writable outbox is
// /srv/fa-outbox: the minted host directory is bound
// there, and must exist before the stack starts (a bind
// of a missing source is refused, never made as root).
// Every mail name is required and none defaulted; the key
// and the streams, which the outbox refuses, are no compose
// name at all.
Deno.test('compose binds the minted outbox where the server writes',
() => {
    const server = serverService();
    assertStringIncludes(
        server, '\n            FA_MAIL_TRANSPORT: outbox:/srv/fa-outbox\n',
    );
    assertStringIncludes(
        server,
        '\n            FA_MAIL_FROM: ${FA_MAIL_FROM:?required}\n',
    );
    assertStringIncludes(
        server,
        '\n            FA_PUBLIC_ORIGIN: ${FA_PUBLIC_ORIGIN:?required}\n',
    );
    assertStringIncludes(
        server,
        '\n        volumes:\n'
            + '            - type: bind\n'
            + '              source: ${FA_MAIL_OUTBOX_DIRECTORY:?required}\n'
            + '              target: /srv/fa-outbox\n',
    );
    const compose = Deno.readTextFileSync('compose.yaml');
    assertEquals(compose.includes('FA_MAIL_API_KEY'), false);
    assertEquals(compose.includes('FA_MAIL_STREAM_'), false);
    assertEquals(
        compose.match(/\$\{FA_MAIL_\w+:-|\$\{FA_PUBLIC_ORIGIN:-/g),
        null,
    );
    const dockerfile = Deno.readTextFileSync('Dockerfile');
    const runtime = dockerfile.slice(dockerfile.indexOf(' AS runtime'));
    assertMatch(runtime, /\nWORKDIR \/srv\n/);
    assertStringIncludes(
        server,
        '\n            - ./render-out/fusion-angle\n            - serve\n',
    );
});
