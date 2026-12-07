import {
    assertEquals, assertMatch, assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import { USAGE, dispatch } from '../server/main.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { toolchainEnv } from './fixtures/toolchain-env.ts';

const SITE = new URL('file:///nowhere/site/');

Deno.test('usage names the three verbs', () => {
    assertMatch(USAGE, /serve/);
    assertMatch(USAGE, /seed/);
    assertMatch(USAGE, /wipe/);
    assertNotMatch(USAGE, /migrate/);
});

Deno.test('no verb is exit 2', async () => {
    assertStrictEquals(await dispatch(SITE, []), 2);
});

Deno.test('an unknown verb is exit 2', async () => {
    assertStrictEquals(await dispatch(SITE, ['frobnicate']), 2);
});

// Seed owns the roles and the reduction; migrate is no verb.
Deno.test('migrate is an unknown verb, exit 2', async () => {
    assertStrictEquals(await dispatch(SITE, ['migrate']), 2);
});

Deno.test('no script or compose file names migrate', () => {
    const files = [
        'compose.yaml',
        ...Array.from(
            Deno.readDirSync('bin'),
            (entry) => 'bin/' + entry.name,
        ),
    ];
    for (const file of files) {
        const text = Deno.readTextFileSync(file);
        assertNotMatch(text, /\bmigrate\b/, file);
        assertNotMatch(text, /postgres-migrate/, file);
    }
});

// A boot fault is recorded and exits 1; it no longer
// rejects out of dispatch. Swap Deno.stderr's writeSync
// for one body to read the record back — the writer is
// the sink boot.ts holds, so no fixture can stand in.
async function stderrText(
    body: () => Promise<number>,
): Promise<{ code: number; text: string }> {
    const original = Deno.stderr.writeSync;
    const chunks: string[] = [];
    const install = (writeSync: unknown) => {
        Object.defineProperty(Deno.stderr, 'writeSync', {
            value: writeSync,
            configurable: true,
            writable: true,
        });
    };
    install((bytes: Uint8Array) => {
        chunks.push(new TextDecoder().decode(bytes));
        return bytes.length;
    });
    try {
        return { code: await body(), text: chunks.join('') };
    } finally {
        install(original);
    }
}

Deno.test('serve refuses any option with exit 1',
async () => {
    const result = await stderrText(
        () => dispatch(SITE, ['serve', '--port', '80']),
    );
    assertStrictEquals(result.code, 1);
    assertMatch(result.text, /no arguments/i);
});

// A boot fault whose raw message carries FA_POSTGRES_API_URL
// whole: postgres.js parses the URL with `new URL`, and
// the TypeError names the string it was handed. The child
// runs ./build's generated entry shape, so this pins the
// compiled binary's path and not a test-only one.
const LEAKY_SECRET = 'never-reaches-the-logs';
const LEAKY_URL =
    `postgres://fa_root:${LEAKY_SECRET}@@@bad host/db`;

const DISPATCH_PROGRAM = 'import { dispatch } from '
    + `'${import.meta.resolve('../server/main.ts')}';\n`
    + 'Deno.exit(await dispatch('
    + `new URL('${SITE.href}'), Deno.args));\n`;

// The compiled binary's entry: dispatch with the log the
// build embeds, UTF-8 as base64, as bin/build writes it.
function builtProgram(log: string): string {
    const bytes = new TextEncoder().encode(log);
    return 'import { dispatch, embeddedCommit } from '
        + `'${import.meta.resolve('../server/main.ts')}';\n`
        + 'Deno.exit(await dispatch('
        + `new URL('${SITE.href}'), Deno.args, embeddedCommit('`
        + btoa(String.fromCharCode(...bytes))
        + `')));\n`;
}

// A build's log: its head commit, with the given subject.
function headLog(sha: string, subject: string): string {
    return sha + ' 1795240408 ' + subject + '\n';
}

Deno.test('a failed serve boot redacts FA_POSTGRES_API_URL',
async () => {
    // signal only bounds the async output() — the sync
    // outputSync() ignores it and blocks regardless.
    const result = await new Deno.Command('deno', {
        args: [
            'eval', '--frozen', '--config', 'deno.json',
            '--allow-env', '--allow-net', '--allow-read',
            builtProgram(headLog(TEST_GIT_SHA, 'Build')), 'serve',
        ],
        signal: AbortSignal.timeout(60_000),
        env: {
            FA_POSTGRES_API_URL: LEAKY_URL,
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_PORT: '8099',
            FA_GIT_SHA: TEST_GIT_SHA,
            FA_NOTIFICATION_STREAMS_PER_IDENTITY: '16',
            FA_NOTIFICATION_STREAMS_PER_PROCESS: '1024',
            FA_NOTIFICATION_HEARTBEAT_SECONDS: '20',
        },
    }).output();
    const stderr = new TextDecoder().decode(result.stderr);
    assertStrictEquals(result.code, 1);
    assertMatch(stderr, /"message":"boot failed"/);
    assertNotMatch(stderr, new RegExp(LEAKY_SECRET));
});

type ChildRun = {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
};

type VerbRun = ChildRun & {
    readonly records: readonly Readonly<Record<string, unknown>>[];
};

// Launchers and operator shells export FA_GIT_SHA, so the
// child gets only the toolchain's variables and the ones
// named here: an absence is never the ambient env's.
async function childAlone(
    program: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
): Promise<ChildRun> {
    const result = await new Deno.Command('deno', {
        args: [
            'eval', '--frozen', '--config', 'deno.json',
            '--allow-env', '--allow-net', '--allow-read',
            program, ...args,
        ],
        signal: AbortSignal.timeout(60_000),
        clearEnv: true,
        env: { ...toolchainEnv(), ...env },
    }).output();
    return {
        code: result.code,
        stdout: new TextDecoder().decode(result.stdout),
        stderr: new TextDecoder().decode(result.stderr),
    };
}

// A verb's stderr is its JSON lines, one record each.
async function verbAlone(
    program: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
): Promise<VerbRun> {
    const run = await childAlone(program, args, env);
    return {
        ...run,
        records: run.stderr.split('\n')
            .filter((line) => line !== '')
            .map((line) =>
                JSON.parse(line) as Record<string, unknown>),
    };
}

const LISTEN_ENV = {
    FA_POSTGRES_API_URL: LEAKY_URL,
    FA_JWT_HMAC_SIGNING_KEY: 'k',
    FA_PORT: '8099',
    FA_NOTIFICATION_STREAMS_PER_IDENTITY: '16',
    FA_NOTIFICATION_STREAMS_PER_PROCESS: '1024',
    FA_NOTIFICATION_HEARTBEAT_SECONDS: '20',
};

// The refusal is the verb's one error line, before any
// connection, and names no build: none was read.
function assertRefused(run: VerbRun, message: string): void {
    assertStrictEquals(run.code, 1, run.stderr);
    assertStrictEquals(run.records.length, 1, run.stderr);
    assertEquals(
        Object.keys(run.records[0]!),
        ['at', 'level', 'message'],
    );
    assertStrictEquals(run.records[0]!['level'], 'error');
    assertStrictEquals(run.records[0]!['message'], message);
    assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
}

Deno.test('a boot without FA_GIT_SHA refuses before connecting',
async () => {
    assertRefused(
        await verbAlone(DISPATCH_PROGRAM, ['serve'], LISTEN_ENV),
        'missing required env FA_GIT_SHA',
    );
});

Deno.test('seed without FA_GIT_SHA refuses', async () => {
    assertRefused(
        await verbAlone(DISPATCH_PROGRAM, ['seed', '--mock-data'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL,
        }),
        'missing required env FA_GIT_SHA',
    );
});

Deno.test('wipe without FA_GIT_SHA refuses', async () => {
    assertRefused(
        await verbAlone(DISPATCH_PROGRAM, ['wipe'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL,
        }),
        'missing required env FA_GIT_SHA',
    );
});

// Each verb's safe-message set lets the refusal through,
// so 'boot failed', 'seed failed', and 'wipe failed' do
// not mask it.
Deno.test('a malformed FA_GIT_SHA refuses each verb',
async () => {
    const malformed = TEST_GIT_SHA.toUpperCase();
    const runs = await Promise.all([
        verbAlone(DISPATCH_PROGRAM, ['serve'], {
            ...LISTEN_ENV, FA_GIT_SHA: malformed,
        }),
        verbAlone(DISPATCH_PROGRAM, ['seed', '--mock-data'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: malformed,
        }),
        verbAlone(DISPATCH_PROGRAM, ['wipe'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: malformed,
        }),
    ]);
    for (const run of runs) {
        assertRefused(run, 'FA_GIT_SHA must be 40 lowercase hex');
        assertNotMatch(run.stderr, new RegExp(malformed));
    }
});

Deno.test('seed and wipe failures name the build', async () => {
    const env = {
        FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: TEST_GIT_SHA,
    };
    const [seed, wipe] = await Promise.all([
        verbAlone(DISPATCH_PROGRAM, ['seed', '--mock-data'], env),
        verbAlone(DISPATCH_PROGRAM, ['wipe'], env),
    ]);
    for (const [run, message] of [
        [seed!, 'seed failed'],
        [wipe!, 'wipe failed'],
    ] as const) {
        assertStrictEquals(run.code, 1, run.stderr);
        assertStrictEquals(run.records.length, 1, run.stderr);
        assertStrictEquals(run.records[0]!['message'], message);
        assertStrictEquals(
            run.records[0]!['gitSha'], TEST_GIT_SHA,
        );
        assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    }
});

// The build is read and proven before the connection
// fails, so the boot error line names it.
Deno.test('a failed serve boot names the build', async () => {
    const run = await verbAlone(
        builtProgram(headLog(TEST_GIT_SHA, 'Build')), ['serve'], {
            ...LISTEN_ENV, FA_GIT_SHA: TEST_GIT_SHA,
        },
    );
    assertStrictEquals(run.code, 1, run.stderr);
    assertStrictEquals(run.records.length, 1, run.stderr);
    assertStrictEquals(run.records[0]!['message'], 'boot failed');
    assertStrictEquals(run.records[0]!['gitSha'], TEST_GIT_SHA);
    assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
});

Deno.test('help answers without FA_GIT_SHA', async () => {
    const runs = await Promise.all([
        verbAlone(DISPATCH_PROGRAM, ['seed', '--help'], {}),
        verbAlone(DISPATCH_PROGRAM, ['wipe', '--help'], {}),
        verbAlone(DISPATCH_PROGRAM, ['wipe', '--print-start-command'], {}),
    ]);
    assertEquals(
        runs.map((run) => [run.code, run.stdout, run.stderr]),
        [
            [0, 'Usage: postgres-seed --bootstrap|--mock-data\n', ''],
            [0, 'Usage: postgres-wipe [--print-start-command]\n', ''],
            [
                0,
                'env FA_GIT_SHA=$RENDER_GIT_COMMIT'
                    + ' ./render-out/fusion-angle wipe',
                '',
            ],
        ],
    );
});

const OTHER_BUILD_SHA = 'fedcba9876543210fedcba9876543210fedcba98';
const OTHER_BUILD_PROGRAM = builtProgram(
    headLog(OTHER_BUILD_SHA, 'Build'),
);

// The refusal is the verb's one error line, before any
// connection, naming both shas.
function assertNotTheBuild(run: VerbRun): void {
    assertStrictEquals(run.code, 1, run.stderr);
    assertStrictEquals(run.records.length, 1, run.stderr);
    assertEquals(
        Object.keys(run.records[0]!),
        ['at', 'level', 'message', 'gitSha', 'buildSha'],
    );
    assertStrictEquals(run.records[0]!['level'], 'error');
    assertStrictEquals(
        run.records[0]!['message'], 'FA_GIT_SHA is not the build',
    );
    assertStrictEquals(run.records[0]!['gitSha'], TEST_GIT_SHA);
    assertStrictEquals(run.records[0]!['buildSha'], OTHER_BUILD_SHA);
    assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
}

Deno.test('seed from a build that is not FA_GIT_SHA refuses',
async () => {
    assertNotTheBuild(await verbAlone(
        OTHER_BUILD_PROGRAM, ['seed', '--mock-data'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: TEST_GIT_SHA,
        },
    ));
});

Deno.test('serve from a build that is not FA_GIT_SHA refuses',
async () => {
    assertNotTheBuild(await verbAlone(
        OTHER_BUILD_PROGRAM, ['serve'], {
            ...LISTEN_ENV, FA_GIT_SHA: TEST_GIT_SHA,
        },
    ));
});

Deno.test('wipe from a build that is not FA_GIT_SHA refuses',
async () => {
    assertNotTheBuild(await verbAlone(
        OTHER_BUILD_PROGRAM, ['wipe'], {
            FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: TEST_GIT_SHA,
        },
    ));
});

// Git keeps a carriage return in a subject. A subject the
// log cannot keep drops alone: the build is still proven.
Deno.test('a build whose subject breaks the line is proven',
async () => {
    const env = {
        FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: TEST_GIT_SHA,
    };
    const built = (subject: string): string =>
        builtProgram(headLog(OTHER_BUILD_SHA, subject));
    const runs = await Promise.all([
        ...['a\rb', 'a\u2028b', 'a\u2029b'].map((subject) =>
            verbAlone(built(subject), ['seed', '--mock-data'], env)),
        verbAlone(built('a\rb'), ['wipe'], env),
        verbAlone(built('a\rb'), ['serve'], {
            ...LISTEN_ENV, FA_GIT_SHA: TEST_GIT_SHA,
        }),
    ]);
    for (const run of runs) assertNotTheBuild(run);
});

// A log that names no commit can prove nothing, so the
// build stops before any verb: no verb runs unproven.
Deno.test('a build whose log names no commit runs no verb',
async () => {
    const broken = builtProgram(OTHER_BUILD_SHA + '\n');
    const env = {
        FA_POSTGRES_OWNER_URL: LEAKY_URL, FA_GIT_SHA: TEST_GIT_SHA,
    };
    const runs = await Promise.all([
        childAlone(broken, ['seed', '--mock-data'], env),
        childAlone(broken, ['wipe'], env),
        childAlone(broken, ['serve'], {
            ...LISTEN_ENV, FA_GIT_SHA: TEST_GIT_SHA,
        }),
    ]);
    for (const run of runs) {
        assertStrictEquals(run.code, 1, run.stderr);
        assertMatch(run.stderr, /the build embeds no commit/);
        assertNotMatch(run.stderr, /failed/);
        assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    }
});
