import {
    assertEquals, assertFalse, assertMatch, assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import { fromFileUrl, join } from '@std/path';
import {
    MAIL_API_KEY_MALFORMED,
    MAIL_API_KEY_MISSING,
    MAIL_API_KEY_REFUSED,
    MAIL_FROM_MALFORMED,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_TRANSPORT_MALFORMED,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    OUTBOX_NOT_PRIVATE,
    OUTBOX_NOT_WRITABLE,
    PUBLIC_ORIGIN_MALFORMED,
    readMailEnv,
} from '../server/mail-env.ts';
import { listeningMailFieldsOf } from '../server/boot.ts';
import { CLIENT_ADDRESS_MALFORMED } from '../server/client-address.ts';
import { USAGE, dispatch } from '../server/main.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { scratchDirectories } from
    './fixtures/scratch-directory.ts';
import { toolchainEnv } from './fixtures/toolchain-env.ts';

const SITE = new URL('file:///nowhere/site/');

const scratch = scratchDirectories('fa-server-main-');

// Absolute, since a child may be launched from a directory
// of its own.
const REPOSITORY = fromFileUrl(import.meta.resolve('../'));
const CONFIG = join(REPOSITORY, 'deno.json');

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

// The mail names are set and the outbox is the child's to
// write, so the boot still reaches the connection.
Deno.test('a failed serve boot redacts FA_POSTGRES_API_URL',
async () => {
    const result = await serveChild(
        builtProgram(headLog(TEST_GIT_SHA, 'Build')),
        { FA_GIT_SHA: TEST_GIT_SHA },
    );
    assertStrictEquals(result.code, 1);
    assertMatch(result.stderr, /"message":"boot failed"/);
    assertNotMatch(result.stderr, new RegExp(LEAKY_SECRET));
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
//
// The child is `deno run` with its program on stdin, and
// never `deno eval`, which holds every permission whatever
// flags it is given: a grant on it would bind nothing.
// `fileGrants` is all the child may read and write, and
// `cwd` is where a relative grant resolves.
async function launched(
    program: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
    fileGrants: readonly string[],
    cwd: string,
): Promise<ChildRun> {
    const child = new Deno.Command('deno', {
        args: [
            'run', '--frozen', '--config', CONFIG, '--no-prompt',
            '--allow-env', '--allow-net',
            ...fileGrants, '-', ...args,
        ],
        cwd,
        // signal only bounds the async output() — the sync
        // outputSync() ignores it and blocks regardless.
        signal: AbortSignal.timeout(60_000),
        clearEnv: true,
        env: { ...toolchainEnv(), ...env },
        stdin: 'piped',
        stdout: 'piped',
        stderr: 'piped',
    }).spawn();
    const stdin = child.stdin.getWriter();
    await stdin.write(new TextEncoder().encode(program));
    await stdin.close();
    const result = await child.output();
    return {
        code: result.code,
        stdout: new TextDecoder().decode(result.stdout),
        stderr: new TextDecoder().decode(result.stderr),
    };
}

// A child that may write nothing: seed, wipe, and help.
function childAlone(
    program: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
): Promise<ChildRun> {
    return launched(
        program, args, env, ['--allow-read'], REPOSITORY,
    );
}

// A verb's stderr is its JSON lines, one record each.
function recordsOf(run: ChildRun): VerbRun {
    return {
        ...run,
        records: run.stderr.split('\n')
            .filter((line) => line !== '')
            .map((line) =>
                JSON.parse(line) as Record<string, unknown>),
    };
}

async function verbAlone(
    program: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
): Promise<VerbRun> {
    return recordsOf(await childAlone(program, args, env));
}

// Every name serve reads but FA_GIT_SHA, its mail an
// outbox at `outbox`.
function listenEnv(outbox: string): Record<string, string> {
    return {
        FA_POSTGRES_API_URL: LEAKY_URL,
        FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
        FA_PORT: '8099',
        FA_NOTIFICATION_STREAMS_PER_IDENTITY: '16',
        FA_NOTIFICATION_STREAMS_PER_PROCESS: '1024',
        FA_NOTIFICATION_HEARTBEAT_SECONDS: '20',
        FA_CLIENT_ADDRESS: 'socket',
        FA_MAIL_TRANSPORT: 'outbox:' + outbox,
        FA_MAIL_FROM: 'serve@localhost',
        FA_PUBLIC_ORIGIN: 'http://localhost:8099',
    };
}

// serve alone, over `ground`: a directory named
// canonically, since a symlinked spelling of a granted
// path is not granted. `ground` is all the child may
// write; its outbox is fa-outbox there, which boot makes
// unless the test did. `env` adds to the listen env or
// changes it.
function serveOver(
    ground: string,
    program: string,
    env: Readonly<Record<string, string>>,
): Promise<ChildRun> {
    return launched(
        program,
        ['serve'],
        { ...listenEnv(join(ground, 'fa-outbox')), ...env },
        ['--allow-read', '--allow-write=' + ground],
        REPOSITORY,
    );
}

// serve alone, over a scratch directory of its own.
function serveChild(
    program: string,
    env: Readonly<Record<string, string>>,
): Promise<ChildRun> {
    return serveOver(Deno.realPathSync(scratch()), program, env);
}

async function serveAlone(
    program: string,
    env: Readonly<Record<string, string>>,
): Promise<VerbRun> {
    return recordsOf(await serveChild(program, env));
}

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
        await serveAlone(DISPATCH_PROGRAM, {}),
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
        serveAlone(DISPATCH_PROGRAM, { FA_GIT_SHA: malformed }),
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
    const run = await serveAlone(
        builtProgram(headLog(TEST_GIT_SHA, 'Build')),
        { FA_GIT_SHA: TEST_GIT_SHA },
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
    assertNotTheBuild(await serveAlone(
        OTHER_BUILD_PROGRAM, { FA_GIT_SHA: TEST_GIT_SHA },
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
        serveAlone(built('a\rb'), { FA_GIT_SHA: TEST_GIT_SHA }),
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
        serveChild(broken, { FA_GIT_SHA: TEST_GIT_SHA }),
    ]);
    for (const run of runs) {
        assertStrictEquals(run.code, 1, run.stderr);
        assertMatch(run.stderr, /the build embeds no commit/);
        assertNotMatch(run.stderr, /failed/);
        assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    }
});

// A header a client may write, which no line may repeat.
const CHOSEN_HEADER = 'x-client-chosen-header';

// FA_CLIENT_ADDRESS has no default and two values. Each
// refusal is serve's one error line, on stderr, naming the
// build and never the value given.
for (
    const [what, value, message] of [
        [
            'an empty FA_CLIENT_ADDRESS', '',
            'missing required env FA_CLIENT_ADDRESS',
        ],
        [
            'a header a client may write',
            'header:' + CHOSEN_HEADER,
            CLIENT_ADDRESS_MALFORMED,
        ],
    ] as const
) {
    Deno.test('serve refuses ' + what + ' by name', async () => {
        const run = await serveAlone(
            builtProgram(headLog(TEST_GIT_SHA, 'Build')),
            { FA_GIT_SHA: TEST_GIT_SHA, FA_CLIENT_ADDRESS: value },
        );
        assertStrictEquals(run.code, 1, run.stderr);
        assertStrictEquals(run.stdout, '');
        assertEquals(run.records, [{
            at: run.records[0]?.['at'],
            level: 'error',
            message,
            gitSha: TEST_GIT_SHA,
        }]);
        assertNotMatch(run.stderr, new RegExp(CHOSEN_HEADER));
        assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    });
}

// A key no line may repeat.
const MAIL_KEY = 'mail-key-that-reaches-no-log';

// A stream for each purpose, by the variable that names it.
const MAIL_STREAMS = {
    FA_MAIL_STREAM_SIGN_UP: 'sign-up',
    FA_MAIL_STREAM_INVITATION: 'invitation',
    FA_MAIL_STREAM_PASSWORD_RESET: 'password-reset',
};

// Each mail refusal boot can meet before it proves its
// outbox, by the one name that brings it on.
const MAIL_REFUSALS: readonly (readonly [
    string, Readonly<Record<string, string>>, string,
])[] = [
    [
        'a transport that is no transport',
        { FA_MAIL_TRANSPORT: 'smtp' },
        MAIL_TRANSPORT_MALFORMED,
    ],
    [
        'a key given with an outbox',
        { FA_MAIL_API_KEY: MAIL_KEY },
        MAIL_API_KEY_REFUSED,
    ],
    [
        'a stream given with an outbox',
        { FA_MAIL_STREAM_SIGN_UP: 'sign-up' },
        MAIL_STREAM_SIGN_UP_REFUSED,
    ],
    [
        'a provider with no stream for a purpose',
        {
            ...MAIL_STREAMS,
            FA_MAIL_TRANSPORT: 'provider:postmark',
            FA_MAIL_API_KEY: MAIL_KEY,
            FA_MAIL_STREAM_SIGN_UP: '',
        },
        'missing required env FA_MAIL_STREAM_SIGN_UP',
    ],
    [
        'a sender that is no address',
        { FA_MAIL_FROM: 'no address' },
        MAIL_FROM_MALFORMED,
    ],
    [
        'a public origin over http',
        { FA_PUBLIC_ORIGIN: 'http://fusionangle.test' },
        PUBLIC_ORIGIN_MALFORMED,
    ],
    [
        'provider without a key',
        { FA_MAIL_TRANSPORT: 'provider:postmark' },
        MAIL_API_KEY_MISSING,
    ],
    [
        'a provider that names no vendor',
        { FA_MAIL_TRANSPORT: 'provider', FA_MAIL_API_KEY: MAIL_KEY },
        MAIL_VENDOR_MISSING,
    ],
    [
        'a vendor this build does not know',
        {
            FA_MAIL_TRANSPORT: 'provider:mailgun',
            FA_MAIL_API_KEY: MAIL_KEY,
        },
        MAIL_VENDOR_UNKNOWN,
    ],
];

// A mail refusal is serve's one error line. It names the
// build, which was proven first, and the refusal by its
// constant, where a message off boot's allowlist would
// read 'boot failed'. The connection would have failed
// with exactly that, so the refusal came before it. No
// line holds a value of the env.
function assertMailRefused(run: VerbRun, message: string): void {
    assertStrictEquals(run.code, 1, run.stderr);
    assertStrictEquals(run.stdout, '');
    assertStrictEquals(run.records.length, 1, run.stderr);
    assertEquals(
        Object.keys(run.records[0]!),
        ['at', 'level', 'message', 'gitSha'],
    );
    assertStrictEquals(run.records[0]!['level'], 'error');
    assertStrictEquals(run.records[0]!['message'], message);
    assertStrictEquals(run.records[0]!['gitSha'], TEST_GIT_SHA);
    assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    assertNotMatch(run.stderr, new RegExp(MAIL_KEY));
}

for (const [what, env, message] of MAIL_REFUSALS) {
    Deno.test('serve refuses ' + what + ' by name', async () => {
        assertMailRefused(
            await serveAlone(
                builtProgram(headLog(TEST_GIT_SHA, 'Build')),
                { ...env, FA_GIT_SHA: TEST_GIT_SHA },
            ),
            message,
        );
    });
}

// A key no header can hold is refused before boot listens,
// and no line holds either part of it.
const MAIL_KEY_TAIL = 'mail-key-tail-that-reaches-no-log';

Deno.test('serve refuses a key no header can hold by name',
async () => {
    const run = await serveAlone(
        builtProgram(headLog(TEST_GIT_SHA, 'Build')),
        {
            FA_GIT_SHA: TEST_GIT_SHA,
            FA_MAIL_TRANSPORT: 'provider:postmark',
            FA_MAIL_API_KEY: MAIL_KEY + '\r\n' + MAIL_KEY_TAIL,
        },
    );
    assertMailRefused(run, MAIL_API_KEY_MALFORMED);
    assertNotMatch(run.stderr, new RegExp(MAIL_KEY_TAIL));
});

// Postmark, with its key and its streams, passes the mail
// env; past it, the boot fails at the connection. No line
// holds the key, and no outbox is made.
Deno.test('serve takes provider:postmark with a key', async () => {
    const ground = Deno.realPathSync(scratch());
    const run = recordsOf(await serveOver(
        ground,
        builtProgram(headLog(TEST_GIT_SHA, 'Build')),
        {
            ...MAIL_STREAMS,
            FA_GIT_SHA: TEST_GIT_SHA,
            FA_MAIL_TRANSPORT: 'provider:postmark',
            FA_MAIL_API_KEY: MAIL_KEY,
        },
    ));
    assertStrictEquals(run.code, 1, run.stderr);
    assertEquals(
        run.records.map((record) => record['message']),
        ['boot failed'],
    );
    assertNotMatch(run.stderr, new RegExp(MAIL_KEY));
    assertNotMatch(run.stderr, new RegExp(LEAKY_SECRET));
    assertEquals(namesIn(ground), []);
});

// The listening line names each purpose's stream under a
// provider, where two values swapped are the operator's to
// see, and holds no key. An outbox has no streams, so its
// line names the transport alone.
Deno.test('the listening line names the streams of a provider',
() => {
    const mail = {
        FA_MAIL_FROM: 'serve@localhost',
        FA_PUBLIC_ORIGIN: 'http://localhost:8099',
    };
    const provider: Readonly<Record<string, string>> = {
        ...mail,
        ...MAIL_STREAMS,
        FA_MAIL_TRANSPORT: 'provider:postmark',
        FA_MAIL_API_KEY: MAIL_KEY,
    };
    const fields = listeningMailFieldsOf(
        readMailEnv((name) => provider[name]),
    );
    assertEquals(fields, {
        mailTransport: 'provider',
        mailStreams: {
            'sign-up': 'sign-up',
            'invitation': 'invitation',
            'password-reset': 'password-reset',
        },
    });
    assertNotMatch(JSON.stringify(fields), new RegExp(MAIL_KEY));
    const outbox: Readonly<Record<string, string>> = {
        ...mail,
        FA_MAIL_TRANSPORT: 'outbox:/srv/fa-outbox',
    };
    assertEquals(
        listeningMailFieldsOf(readMailEnv((name) => outbox[name])),
        { mailTransport: 'outbox' },
    );
});

// Postmark is the one vendor: each name the adapter once
// knew is now a vendor this build does not know, refused
// by name before anything listens, and no line holds the
// key given with it.
Deno.test('serve refuses each retired vendor as one it does'
    + ' not know',
async () => {
    const runs = await Promise.all(
        ['resend', 'sendgrid', 'sendgrid-eu'].map((vendor) =>
            serveAlone(
                builtProgram(headLog(TEST_GIT_SHA, 'Build')),
                {
                    FA_GIT_SHA: TEST_GIT_SHA,
                    FA_MAIL_TRANSPORT: 'provider:' + vendor,
                    FA_MAIL_API_KEY: MAIL_KEY,
                },
            )),
    );
    for (const run of runs) {
        assertMailRefused(run, MAIL_VENDOR_UNKNOWN);
    }
});

function namesIn(directory: string): string[] {
    return Array.from(
        Deno.readDirSync(directory), (entry) => entry.name,
    );
}

// An outbox at `mode` whatever the umask, made before the
// serve as a host makes the directory compose mounts.
function foundOutbox(ground: string, mode: number): string {
    const outbox = join(ground, 'fa-outbox');
    Deno.mkdirSync(outbox);
    Deno.chmodSync(outbox, mode);
    return outbox;
}

// serve over a ground the test laid out first.
async function serveFound(ground: string): Promise<VerbRun> {
    return recordsOf(await serveOver(
        ground,
        builtProgram(headLog(TEST_GIT_SHA, 'Build')),
        { FA_GIT_SHA: TEST_GIT_SHA },
    ));
}

// A message file is 0644 and holds a live link, so its
// directory is what keeps it. One that group or others can
// list is refused at boot, by name, before anything is
// written there.
for (const mode of [0o755, 0o777]) {
    Deno.test('serve refuses an outbox of mode '
        + mode.toString(8) + ', which others can list, by name',
    async () => {
        const ground = Deno.realPathSync(scratch());
        const outbox = foundOutbox(ground, mode);
        assertMailRefused(
            await serveFound(ground), OUTBOX_NOT_PRIVATE,
        );
        assertEquals(namesIn(outbox), []);
    });
}

// The link's target is a good directory, and is still
// refused: whoever may write the link's directory chooses
// where the next message lands.
Deno.test('serve refuses an outbox that is a symbolic link'
    + ' by name',
async () => {
    const ground = Deno.realPathSync(scratch());
    const real = join(ground, 'real');
    Deno.mkdirSync(real);
    Deno.chmodSync(real, 0o700);
    Deno.symlinkSync(real, join(ground, 'fa-outbox'));
    assertMailRefused(
        await serveFound(ground), OUTBOX_NOT_PRIVATE,
    );
    assertEquals(namesIn(real), []);
});

// 0700 is what boot makes, and 0733 what compose mounts:
// others enter and write it and never list it. Past
// either, the boot fails at the connection.
for (const mode of [0o700, 0o733]) {
    Deno.test('serve takes an outbox of mode '
        + mode.toString(8),
    async () => {
        const ground = Deno.realPathSync(scratch());
        const outbox = foundOutbox(ground, mode);
        const run = await serveFound(ground);
        assertStrictEquals(run.code, 1, run.stderr);
        assertEquals(
            run.records.map((record) => record['message']),
            ['boot failed'],
        );
        assertEquals(namesIn(outbox), []);
    });
}

function isDirectory(path: string): boolean {
    try {
        return Deno.statSync(path).isDirectory;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) return false;
        throw error;
    }
}

// The compiled binary's file grants are relative, read
// and write on fa-outbox alone, which deno resolves
// against the directory the server is launched from. So
// the one outbox it may use is fa-outbox there, named by
// its canonical path; any other directory is refused at
// boot, by name, and never met later as a send that
// failed. The read grant is what lets boot examine the
// directory: with the write grant alone it makes the
// directory, can prove nothing of it, and refuses.
Deno.test('relative grants admit fa-outbox where the server'
    + ' is launched, and no other outbox',
async () => {
    const launch = Deno.realPathSync(scratch());
    const sibling = Deno.realPathSync(scratch());
    const unread = Deno.realPathSync(scratch());
    const served = async (
        cwd: string,
        outbox: string,
        fileGrants: readonly string[],
    ): Promise<VerbRun> =>
        recordsOf(await launched(
            builtProgram(headLog(TEST_GIT_SHA, 'Build')),
            ['serve'],
            { ...listenEnv(outbox), FA_GIT_SHA: TEST_GIT_SHA },
            fileGrants,
            cwd,
        ));
    const both = [
        '--allow-read=fa-outbox', '--allow-write=fa-outbox',
    ];
    const [admitted, refused, unproven] = await Promise.all([
        served(launch, join(launch, 'fa-outbox'), both),
        served(launch, join(sibling, 'fa-outbox'), both),
        served(
            unread, join(unread, 'fa-outbox'),
            ['--allow-write=fa-outbox'],
        ),
    ]);
    // Past its outbox, the boot fails at the connection.
    assertStrictEquals(admitted.code, 1, admitted.stderr);
    assertEquals(
        admitted.records.map((record) => record['message']),
        ['boot failed'],
    );
    assertStrictEquals(
        isDirectory(join(launch, 'fa-outbox')), true,
    );
    assertEquals(namesIn(join(launch, 'fa-outbox')), []);
    assertMailRefused(refused, OUTBOX_NOT_WRITABLE);
    assertFalse(isDirectory(join(sibling, 'fa-outbox')));
    assertMailRefused(unproven, OUTBOX_NOT_PRIVATE);
    assertEquals(namesIn(join(unread, 'fa-outbox')), []);
});
