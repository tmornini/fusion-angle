import {
    assert,
    assertEquals,
    assertNotMatch,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { PostgresError } from 'postgres';
import {
    errorLineOf,
    type HostStepLine,
    hostStepStatements,
    loginOf,
    readHostStepInputs,
    runProgram,
    scramVerifier,
    stepErrorLineOf,
    StepFailure,
    stepperOf,
} from '../bin/render-host-step.ts';
import { FA_ROLES } from '../api/schema-postgres.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    type ToolAnswer,
    withFailClosedTools,
} from './fixtures/fail-closed-tools.ts';
import {
    type RenderTable,
    renderStubRun,
    renderStubRunWithAmbientKey,
} from './render-stub.ts';

// The Render host step's oracle: the program's pure parts,
// its error lines, the gun's source and its stubbed run, and
// the image that carries the program. Every password here is
// generated per run and never printed; every URL names an
// .invalid host.

const HOST = 'FA_POSTGRES_HOST_URL';
const OWNER = 'FA_POSTGRES_OWNER_URL';
const API = 'FA_POSTGRES_API_URL';

const SALT_BYTES = 16;
const KEY_BYTES = 32;

function randomHex(): string {
    return Array.from(
        crypto.getRandomValues(new Uint8Array(SALT_BYTES)),
        (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
}

function base64Of(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes));
}

function bytesOf(base64: string): Uint8Array {
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function randomBase64(length: number): string {
    return base64Of(crypto.getRandomValues(new Uint8Array(length)));
}

// A verifier's shape, built from random bytes: no password
// stands behind it.
function shapedVerifier(): string {
    return `SCRAM-SHA-256$4096:${randomBase64(SALT_BYTES)}`
        + `$${randomBase64(KEY_BYTES)}:${randomBase64(KEY_BYTES)}`;
}

function urlOf(login: string, password: string): string {
    const url = new URL('postgres://db.invalid/fusion_angle');
    url.username = login;
    url.password = password;
    return url.href;
}

function reader(
    values: Readonly<Record<string, string>>,
): (name: string) => string | undefined {
    return (name) => values[name];
}

function assertRefusal(
    attempt: () => unknown,
    message: string,
    values: readonly string[],
): void {
    const error = assertThrows(attempt, Error);
    assertStrictEquals(error.message, message);
    for (const value of values) {
        assert(!error.message.includes(value));
    }
}

const OWNER_LOGIN = 'fa_owner_render';
const API_LOGIN = 'fa_api_render';
const DATABASE = 'fusion_angle';

function guarded(name: string, create: string): string {
    return `DO $$ BEGIN IF to_regrole('${name}') IS NULL`
        + ` THEN ${create}; END IF; END $$`;
}

function createOf(statement: string): string {
    const match = statement.match(/ THEN (.+); END IF; END \$\$$/);
    if (match === null) {
        throw new Error('not a guarded create');
    }
    return match[1]!;
}

Deno.test('host statements follow The host step in order',
() => {
    const ownerVerifier = shapedVerifier();
    const apiVerifier = shapedVerifier();
    assertEquals(hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier,
        apiVerifier,
        database: DATABASE,
    }), [
        guarded('fa_owner', 'CREATE ROLE fa_owner NOLOGIN CREATEROLE'),
        guarded(
            '"fa_owner_render"',
            'CREATE ROLE "fa_owner_render" LOGIN IN ROLE fa_owner',
        ),
        `ALTER ROLE "fa_owner_render" PASSWORD '${ownerVerifier}'`,
        'GRANT fa_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE',
        'ALTER SCHEMA public OWNER TO fa_owner',
        'ALTER DATABASE "fusion_angle" OWNER TO fa_owner',
        'SET LOCAL ROLE fa_owner',
        guarded('fa_api', 'CREATE ROLE fa_api NOLOGIN'),
        guarded(
            '"fa_api_render"',
            'CREATE ROLE "fa_api_render" LOGIN IN ROLE fa_api',
        ),
        `ALTER ROLE "fa_api_render" PASSWORD '${apiVerifier}'`,
        'GRANT CONNECT ON DATABASE "fusion_angle"'
            + ' TO datadog, primaryuser, render_conn',
        'RESET ROLE',
        'REVOKE SET OPTION FOR fa_owner FROM CURRENT_USER',
    ]);
});

Deno.test('host statements quote the database as an identifier',
() => {
    const statements = hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
        database: 'fa"db',
    });
    assertEquals(statements[5], 'ALTER DATABASE "fa""db" OWNER TO fa_owner');
    assertEquals(
        statements[10],
        'GRANT CONNECT ON DATABASE "fa""db"'
            + ' TO datadog, primaryuser, render_conn',
    );
});

Deno.test('host role texts are compose\'s and the seed\'s', () => {
    const statements = hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
        database: DATABASE,
    });
    const composeLines = Deno.readTextFileSync('compose-host-init.sql')
        .split('\n');
    const ownerCreate = createOf(statements[0]!);
    assertEquals(ownerCreate, 'CREATE ROLE fa_owner NOLOGIN CREATEROLE');
    assert(composeLines.includes(`${ownerCreate};`));
    const apiRole = FA_ROLES.find((role) => role.name === 'fa_api');
    assertEquals(createOf(statements[7]!), apiRole?.create);
});

// One order for both host steps: schema public, then the
// database. Once fa_owner owns the database, a non-superuser
// host whose membership inherits nothing has lost the CREATE
// on it that ALTER SCHEMA … OWNER needs.
function handovers(lines: readonly string[]): string[] {
    return lines
        .filter((line) => /^ALTER (SCHEMA|DATABASE) /.test(line))
        .map((line) => line.split(' ').slice(0, 2).join(' '));
}

Deno.test('both host steps hand over the schema, then the'
    + ' database', () => {
    const statements = hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
        database: DATABASE,
    });
    const composeLines = Deno.readTextFileSync('compose-host-init.sql')
        .split('\n');
    const order = ['ALTER SCHEMA', 'ALTER DATABASE'];
    assertEquals(handovers(statements), order);
    assertEquals(handovers(composeLines), order);
});

Deno.test('host statements carry verifiers, never passwords',
async () => {
    const ownerPassword = randomHex();
    const apiPassword = randomHex();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const statements = hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: await scramVerifier(ownerPassword, salt),
        apiVerifier: await scramVerifier(apiPassword, salt),
        database: DATABASE,
    });
    assertEquals(
        statements.filter((statement) =>
            statement.includes(ownerPassword)
            || statement.includes(apiPassword)),
        [],
    );
});

Deno.test('host statements refuse a verifier off the pattern',
() => {
    const good = shapedVerifier();
    const offPattern = [
        randomHex(),
        `SCRAM-SHA-256$4096:${randomBase64(SALT_BYTES)}`
            + `$${randomBase64(KEY_BYTES)}`,
        good.replace('$4096:', '$1:'),
        `${good}'; DROP ROLE fa_owner; --`,
    ];
    for (const verifier of offPattern) {
        assertRefusal(() => hostStepStatements({
            ownerLogin: OWNER_LOGIN,
            apiLogin: API_LOGIN,
            ownerVerifier: verifier,
            apiVerifier: good,
            database: DATABASE,
        }), `${OWNER} verifier is not SCRAM-SHA-256`, [verifier]);
        assertRefusal(() => hostStepStatements({
            ownerLogin: OWNER_LOGIN,
            apiLogin: API_LOGIN,
            ownerVerifier: good,
            apiVerifier: verifier,
            database: DATABASE,
        }), `${API} verifier is not SCRAM-SHA-256`, [verifier]);
    }
});

Deno.test('host statements refuse a login off the pattern', () => {
    for (const login of ['fusion_angle', 'FA_X', 'fa-x', 'fa_x"']) {
        assertRefusal(() => hostStepStatements({
            ownerLogin: login,
            apiLogin: API_LOGIN,
            ownerVerifier: shapedVerifier(),
            apiVerifier: shapedVerifier(),
            database: DATABASE,
        }), `${OWNER} login must match ^fa_[a-z0-9_]+$`, [login]);
        assertRefusal(() => hostStepStatements({
            ownerLogin: OWNER_LOGIN,
            apiLogin: login,
            ownerVerifier: shapedVerifier(),
            apiVerifier: shapedVerifier(),
            database: DATABASE,
        }), `${API} login must match ^fa_[a-z0-9_]+$`, [login]);
    }
});

Deno.test('a login comes from its URL', () => {
    const password = randomHex();
    assertEquals(
        loginOf(urlOf(OWNER_LOGIN, password), OWNER),
        { name: OWNER_LOGIN, password },
    );
});

Deno.test('a login name off the pattern is refused', () => {
    for (const login of ['fusion_angle', 'FA_X', 'fa-x']) {
        const password = randomHex();
        const url = urlOf(login, password);
        assertRefusal(
            () => loginOf(url, OWNER),
            `${OWNER} login must match ^fa_[a-z0-9_]+$`,
            [login, password, url],
        );
    }
});

// Postgres truncates an identifier to 63 bytes, so two longer
// names could name one role.
const LONGEST_LOGIN = `fa_${'a'.repeat(60)}`;
const TOO_LONG_LOGIN = `${LONGEST_LOGIN}b`;

Deno.test('a login name over 63 bytes is refused', () => {
    const password = randomHex();
    assertEquals(
        loginOf(urlOf(LONGEST_LOGIN, password), OWNER),
        { name: LONGEST_LOGIN, password },
    );
    const url = urlOf(TOO_LONG_LOGIN, password);
    assertRefusal(
        () => loginOf(url, OWNER),
        `${OWNER} login must be at most 63 bytes`,
        [TOO_LONG_LOGIN, password, url],
    );
    assertRefusal(() => hostStepStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: TOO_LONG_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
        database: DATABASE,
    }), `${API} login must be at most 63 bytes`, [TOO_LONG_LOGIN]);
});

Deno.test('a password outside printable ASCII is refused', () => {
    const passwords = [
        `${randomHex()}é`,
        `${randomHex()}\u0007`,
        `${randomHex()}\u007f`,
        '',
    ];
    for (const password of passwords) {
        const url = urlOf(API_LOGIN, password);
        assertRefusal(
            () => loginOf(url, API),
            `${API} password must be printable ASCII`,
            [url, ...(password === '' ? [] : [password])],
        );
    }
});

Deno.test('a value that is not a URL is refused', () => {
    const value = `${randomHex()} not a url`;
    assertRefusal(
        () => loginOf(value, OWNER),
        `${OWNER} is not a URL`,
        [value],
    );
});

Deno.test('the three inputs come from the environment', () => {
    const values = {
        [HOST]: urlOf('fusion_angle', randomHex()),
        [OWNER]: urlOf(OWNER_LOGIN, randomHex()),
        [API]: urlOf(API_LOGIN, randomHex()),
    };
    assertEquals(readHostStepInputs(reader(values)), {
        hostUrl: values[HOST],
        ownerUrl: values[OWNER],
        apiUrl: values[API],
    });
});

Deno.test('each absent input is refused by name', () => {
    for (const absent of [HOST, OWNER, API]) {
        for (const missing of [undefined, '']) {
            const values: Record<string, string> = {
                [HOST]: urlOf('fusion_angle', randomHex()),
                [OWNER]: urlOf(OWNER_LOGIN, randomHex()),
                [API]: urlOf(API_LOGIN, randomHex()),
            };
            const present = [HOST, OWNER, API]
                .filter((name) => name !== absent)
                .map((name) => values[name]!);
            if (missing === undefined) {
                delete values[absent];
            } else {
                values[absent] = missing;
            }
            assertRefusal(
                () => readHostStepInputs(reader(values)),
                `missing required env ${absent}`,
                present,
            );
        }
    }
});

Deno.test('a verifier has 4096 iterations, the salt, and two keys',
async () => {
    const salt = Uint8Array.from(
        { length: SALT_BYTES },
        (_, at) => at + 1,
    );
    const verifier = await scramVerifier(randomHex(), salt);
    const match = verifier.match(
        /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/,
    );
    assert(match !== null);
    assertStrictEquals(match[1], '4096');
    assertEquals(bytesOf(match[2]!), salt);
    assertStrictEquals(bytesOf(match[3]!).length, KEY_BYTES);
    assertStrictEquals(bytesOf(match[4]!).length, KEY_BYTES);
});

Deno.test('a verifier is the password and salt\'s alone', async () => {
    const password = randomHex();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const other = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const verifier = await scramVerifier(password, salt);
    assertStrictEquals(await scramVerifier(password, salt), verifier);
    assert(await scramVerifier(password, other) !== verifier);
    assert(await scramVerifier(randomHex(), salt) !== verifier);
});

// What a connection, TLS, or driver error can carry: the host
// URL, with fusion_angle's password in it.
function decoyUrl(): { url: string; parts: string[] } {
    const password = randomHex();
    const host = `${randomHex()}.invalid`;
    return {
        url: `postgres://fusion_angle:${password}@${host}:5432/db`,
        parts: [password, host, 'postgres://', 'fusion_angle'],
    };
}

const FAILED = {
    level: 'error',
    step: 'connect',
    message: 'host step failed',
};

Deno.test('a thrown error that is not a server error prints'
    + ' only the step', () => {
    const decoy = decoyUrl();
    const thrown: unknown[] = [
        new Error(`connect failed ${decoy.url}`),
        new TypeError(`Invalid URL: '${decoy.url}'`),
        Object.assign(new Error(`write CONNECT_TIMEOUT ${decoy.url}`), {
            code: 'CONNECT_TIMEOUT',
        }),
        `rejected ${decoy.url}`,
    ];
    for (const error of thrown) {
        const line = errorLineOf('connect', error);
        assertEquals(line, FAILED);
        const text = JSON.stringify(line);
        for (const part of decoy.parts) {
            assert(!text.includes(part));
        }
    }
});

Deno.test('a server error prints its step, code, and message', () => {
    const error = new PostgresError({
        message: 'permission denied to create role',
        code: '42501',
    });
    assertEquals(errorLineOf('api login', error), {
        level: 'error',
        step: 'api login',
        code: '42501',
        message: 'permission denied to create role',
    });
});

Deno.test('the program\'s own refusal prints its fixed message', () => {
    const error = assertThrows(
        () => readHostStepInputs(reader({})),
        Error,
    );
    assertEquals(errorLineOf('inputs', error), {
        level: 'error',
        step: 'inputs',
        message: `missing required env ${HOST}`,
    });
});

Deno.test('a program names its own fallback line', () => {
    assertEquals(
        stepErrorLineOf(new Set(), 'rotation', 'connect', new Error('x')),
        { level: 'error', step: 'connect', message: 'rotation failed' },
    );
});

Deno.test('a step failure carries its program\'s fallback text',
async () => {
    const decoy = decoyUrl();
    const failure = await assertRejects(
        () => stepperOf('rotation')('connect', () => {
            throw new Error(decoy.url);
        }),
        StepFailure,
    );
    assert(failure.message === 'rotation failed');
    assertStrictEquals(failure.step, 'connect');
});

Deno.test('the program prints each line once its run succeeds',
async () => {
    const lines: readonly HostStepLine[] = [
        { level: 'info', step: 'owner role', role: 'fa_owner' },
        { level: 'info', step: 'commit', database: 'fusion_angle' },
    ];
    const { calls } = await captureConsole('log', () =>
        runProgram('host step', new Set(), () => Promise.resolve(lines)));
    assertStrictEquals(calls.length, lines.length);
    for (const [index, call] of calls.entries()) {
        assertStrictEquals(call.length, 1);
        const [text] = call;
        assert(typeof text === 'string');
        const { at, ...line } = JSON.parse(text) as HostStepLine;
        assertEquals(line, lines[index]);
        // RFC 3339, zulu: the form an instant prints itself in.
        assert(at !== undefined);
        assertStrictEquals(new Date(at).toISOString(), at);
    }
});

// The gate is the closed set, not the caller's care: a part
// handed its arguments the wrong way round throws a message
// that quotes the URL, and the error line prints none of it.
Deno.test('a login read with swapped arguments prints only the'
    + ' step', () => {
    const decoy = decoyUrl();
    const error = assertThrows(() => loginOf(OWNER, decoy.url), Error);
    assert(error.message === `${decoy.url} is not a URL`);
    const line = errorLineOf('inputs', error);
    assertEquals(line, {
        level: 'error',
        step: 'inputs',
        message: 'host step failed',
    });
    const text = JSON.stringify(line);
    for (const part of decoy.parts) {
        assert(!text.includes(part));
    }
});

const GUN = './bin/render-host-step';

// The PG* names in bin/build's --allow-env list, which
// postgres.js reads: the host program runs the same driver.
function buildPgAllowList(): string[] {
    const build = Deno.readTextFileSync('bin/build')
        .replaceAll('\\\n', '');
    const allowed = build.match(/--allow-env=(\S+)/);
    if (allowed === null) {
        throw new Error('bin/build has no --allow-env list');
    }
    return allowed[1]!.split(',')
        .filter((name) => name.startsWith('PG'));
}

// --cached-only: the job resolves every dependency from the
// image's cache and never asks a registry.
const HOST_STEP_START = 'deno run --frozen --cached-only'
    + ' --config ./host/deno.json'
    + ' --allow-net --allow-env='
    + [HOST, OWNER, API, ...buildPgAllowList()].join(',')
    + ' ./host/render-host-step.ts';

// The start command's own flags, run from the checkout: the
// image's ./host/ is the repository's deno.json and bin/.
function programArgv(): string[] {
    const words = HOST_STEP_START
        .replace('./host/deno.json', './deno.json')
        .replace('./host/render-host-step.ts', './bin/render-host-step.ts')
        .split(' ');
    if (words[0] !== 'deno') {
        throw new Error('the start command does not run deno');
    }
    return words.slice(1);
}

// A closed local port: the program reaches only the URLs it is
// given, and these reach nothing.
const CLOSED = '127.0.0.1:1';

type ErrorLine = Readonly<Record<string, string>>;

Deno.test('the program prints one error line and no URL when'
    + ' it cannot connect', async () => {
    const password = randomHex();
    const users = [randomHex(), `fa_${randomHex()}`, `fa_${randomHex()}`];
    const [host, owner, api] = users.map((user) =>
        `postgres://${user}:${password}@${CLOSED}/fa_db`);
    // The running deno itself: a bare `deno` would resolve to
    // the tools' recorder, which ./bin/test's --allow-run does not
    // name.
    const result = await withFailClosedTools((tools) => tools.runWith(
        Deno.execPath(),
        programArgv(),
        { [HOST]: host!, [OWNER]: owner!, [API]: api! },
    ));
    assertStrictEquals(result.status, 1);
    assertStrictEquals(result.stdout, '');
    const lines = result.stderr.trimEnd().split('\n');
    assertStrictEquals(lines.length, 1);
    const { at, ...line } = JSON.parse(lines[0]!) as ErrorLine;
    assertEquals(line, FAILED);
    assert(at !== undefined && !Number.isNaN(Date.parse(at)));
    const printed = result.stdout + result.stderr;
    for (const secret of [password, CLOSED, ...users]) {
        assert(!printed.includes(secret));
    }
});

// The program passes its own refusal set to its error line:
// a missing variable prints the refusal naming it.
Deno.test('the host program names a missing variable', async () => {
    const hostPassword = randomHex();
    const apiPassword = randomHex();
    const hostUrl = urlOf(`fa_${randomHex()}`, hostPassword);
    const apiUrl = urlOf(API_LOGIN, apiPassword);
    const result = await withFailClosedTools((tools) => tools.runWith(
        Deno.execPath(),
        programArgv(),
        { [HOST]: hostUrl, [API]: apiUrl },
    ));
    const printed = result.stdout + result.stderr;
    assert(
        [hostPassword, apiPassword, hostUrl, apiUrl, '.invalid']
            .every((secret) => !printed.includes(secret)),
        'the program printed a password, a URL, or a host',
    );
    assertStrictEquals(result.status, 1);
    assertStrictEquals(result.stdout, '');
    const lines = result.stderr.trimEnd().split('\n');
    assertStrictEquals(lines.length, 1);
    const { at, ...line } = JSON.parse(lines[0]!) as ErrorLine;
    assertEquals(line, {
        level: 'error',
        step: 'inputs',
        message: `missing required env ${OWNER}`,
    });
    assert(at !== undefined && !Number.isNaN(Date.parse(at)));
});

Deno.test('the gun deploys the owner before its one job', () => {
    const gun = Deno.readTextFileSync('bin/render-host-step');
    const discover = gun.indexOf('discover_render_ids');
    const deploy = gun.indexOf('deploy_latest_at "$OWNER_SERVICE_ID"');
    const job = gun.indexOf('render jobs create "$OWNER_SERVICE_ID"');
    assert(gun.includes('assert_render_cli'));
    assert(discover >= 0 && deploy > discover && job > deploy);
    assertNotMatch(gun, /jobs create "\$SERVICE_ID"/);
    assertNotMatch(gun, /render restart/);
    assertNotMatch(gun, /\|\| true/);
});

Deno.test('the image carries the host program and still serves',
() => {
    const dockerfile = Deno.readTextFileSync('Dockerfile')
        .replace(/\\\n\s*/g, '');
    const runtime = dockerfile.slice(dockerfile.indexOf(' AS runtime'));
    assert(runtime.includes(
        'COPY --from=builder /srv/bin/render-host-step.ts'
            + ' /srv/deno.json /srv/deno.lock ./host/',
    ));
    assert(runtime.includes('exec ./fusion-angle serve'));
});

// The job resolves no package at run time: the runtime user's
// cache holds them from the build.
Deno.test('the image caches the host program\'s dependencies as'
    + ' its runtime user', () => {
    const dockerfile = Deno.readTextFileSync('Dockerfile')
        .replace(/\\\n\s*/g, '');
    const runtime = dockerfile.slice(dockerfile.indexOf(' AS runtime'));
    const copy = runtime.indexOf('./host/\n');
    const user = runtime.indexOf('\nUSER deno\n');
    const cache = runtime.indexOf(
        '\nRUN deno cache --frozen --config ./host/deno.json'
            + ' ./host/render-host-step.ts\n',
    );
    const command = runtime.indexOf('\nCMD ');
    assert(copy >= 0 && user > copy, 'USER deno follows the copy');
    assert(cache > user, 'the cache runs as the runtime user');
    assert(command > cache, 'the cache precedes CMD');
});

// The job runs what the image cached, from the cache alone:
// the start command names the cache step's config and program,
// and forbids a registry fetch.
Deno.test('the start command runs from the image\'s cache alone',
() => {
    const dockerfile = Deno.readTextFileSync('Dockerfile')
        .replace(/\\\n\s*/g, '');
    const cached = dockerfile.match(
        /\nRUN deno cache --frozen (--config \S+) (\S+)\n/,
    );
    if (cached === null) {
        throw new Error('the Dockerfile caches no host program');
    }
    const words = HOST_STEP_START.split(' ');
    assertEquals(words.slice(0, 4), [
        'deno', 'run', '--frozen', '--cached-only',
    ]);
    assert(HOST_STEP_START.includes(` ${cached[1]!} `));
    assertStrictEquals(words[words.length - 1], cached[2]);
});

const SHA = 'a'.repeat(40);
const WEB_ID = 'srv-web';
const OWNER_ID = 'crn-owner';

function render(argv: readonly string[], stdout: unknown): ToolAnswer {
    return {
        tool: 'render',
        argv,
        status: 0,
        stdout: JSON.stringify(stdout),
    };
}

function remoteAnswer(sha: string): ToolAnswer {
    return {
        tool: 'git',
        argv: ['ls-remote', 'origin', 'refs/heads/master'],
        status: 0,
        stdout: `${sha}\trefs/heads/master\n`,
    };
}

// The clean-tree door's one question (bin/clean-tree-lib),
// asked before any outside call.
const DOOR_ARGV = [
    'git', 'status', '--porcelain', '--untracked-files=normal',
];

function doorAnswer(porcelain: string): ToolAnswer {
    return {
        tool: 'git',
        argv: DOOR_ARGV.slice(1),
        status: 0,
        stdout: porcelain,
    };
}

function assertDoorFirst(argvs: readonly (readonly string[])[]): void {
    assertEquals(argvs[0], DOOR_ARGV);
}

const NOT_CLEAN = 'Error: working directory is not clean.\n'
    + '?? scratch\n'
    + 'Commit, then run this again; amend the commit to fix'
    + ' what a run finds.\n';

const COMMITTED_LINE = '{"level":"info","step":"commit"}';

// Render's record of the job's creation opens its log window,
// to the second.
const JOB_CREATED_AT = '2026-11-22T00:00:07.654321Z';
const JOB_LOG_START = '2026-11-22T00:00:07Z';

// A job log is read at most this many times, this many seconds
// apart, until the commit line arrives.
const JOB_LOG_READS = 12;
const JOB_LOG_POLL_SEC = 5;

const MAY_HAVE_COMMITTED = 'Error: host-step job job-1 succeeded'
    + ' and may have committed; read everything it printed, any'
    + ' sign-ins included, in its log in the Render dashboard';

function hostStepTable(deployStatus: string): RenderTable {
    return [
        doorAnswer(''),
        remoteAnswer(SHA),
        render(['postgres', 'list'], [{
            postgres: {
                id: 'dpg-stub',
                name: 'db',
                owner: { id: 'tea-stub' },
            },
        }]),
        render(['services'], [
            { id: WEB_ID, name: 'web', type: 'web_service' },
            { id: OWNER_ID, name: 'owner', type: 'cron_job' },
        ].map((row) => ({
            service: { ...row, serviceDetails: { runtime: 'docker' } },
        }))),
        // Render refuses a cron job a deploy by commit, so
        // the owner deploys its latest, which must name SHA.
        render(
            ['deploys', 'create', OWNER_ID, '--confirm'],
            { id: 'dep-1', status: 'created', commit: { id: SHA } },
        ),
        render(['deploys', 'list', OWNER_ID], [{
            deploy: {
                id: 'dep-1',
                status: deployStatus,
                commit: { id: SHA },
            },
        }]),
        render(
            ['jobs', 'create', OWNER_ID, '--start-command', HOST_STEP_START],
            { id: 'job-1', createdAt: JOB_CREATED_AT },
        ),
        render(['jobs', 'list', OWNER_ID], [
            { id: 'job-1', status: 'succeeded' },
        ]),
        render(['logs'], [{ message: COMMITTED_LINE }]),
        {
            tool: 'sleep',
            argv: [String(JOB_LOG_POLL_SEC)],
            status: 0,
            stdout: '',
        },
    ];
}

function renderCalls(
    argvs: readonly (readonly string[])[],
): (readonly string[])[] {
    return argvs.filter((argv) => argv[0] === 'render');
}

Deno.test('the gun runs the host step job on the owner at SHA',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        hostStepTable('live'),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertDoorFirst(result.argvs);
    assertEquals(renderCalls(result.argvs).map((argv) =>
        argv.slice(0, 4)), [
        ['render', 'postgres', 'list', '-o'],
        ['render', 'services', '-o', 'json'],
        ['render', 'jobs', 'list', OWNER_ID],
        ['render', 'deploys', 'create', OWNER_ID],
        ['render', 'deploys', 'list', OWNER_ID],
        ['render', 'jobs', 'create', OWNER_ID],
        ['render', 'jobs', 'list', OWNER_ID],
        ['render', 'logs', '--resources', 'job-1'],
    ]);
    assertEquals(
        renderCalls(result.argvs).filter((argv) =>
            argv[2] === 'create'),
        [
            [
                'render', 'deploys', 'create', OWNER_ID,
                '--confirm', '-o', 'json',
            ],
            [
                'render', 'jobs', 'create', OWNER_ID,
                '--start-command', HOST_STEP_START,
                '--confirm', '-o', 'json',
            ],
        ],
    );
    assertEquals(
        result.log.filter((line) => line.split(' ').includes(WEB_ID)),
        [],
    );
    assertNotMatch(HOST_STEP_START, /\$/);
    assert(buildPgAllowList().includes('PGPORT'));
    assert(result.stdout.includes(COMMITTED_LINE));
    assert(result.stderr.includes('Revoke the API key'));
});

Deno.test('the gun refuses a SHA that is not origin/master',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', 'b'.repeat(40)],
        hostStepTable('live'),
    );
    assertStrictEquals(result.status, 1);
    assertDoorFirst(result.argvs);
    assert(result.stderr.includes('Error: SHA is not origin/master'));
    assertEquals(renderCalls(result.argvs), []);
});

Deno.test('the gun runs no job when the owner deploy fails',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        hostStepTable('build_failed'),
    );
    assertStrictEquals(result.status, 1);
    assertDoorFirst(result.argvs);
    assert(result.stderr.includes(
        `Error: owner deploy dep-1 of ${OWNER_ID} ended build_failed`,
    ));
    assertEquals(
        renderCalls(result.argvs).filter((argv) =>
            argv[1] === 'jobs' && argv[2] === 'create'),
        [],
    );
});

// A job still running on the owner service could be an earlier
// host step whose wait timed out: the gun refuses, as the
// deploy does, before it deploys or creates a job.
Deno.test('the gun waits out a running owner job', async () => {
    const table = hostStepTable('live').map((answer) =>
        answer.tool === 'render' && answer.argv[0] === 'jobs'
            && answer.argv[1] === 'list'
            ? render(answer.argv, [{ id: 'job-stray', status: 'running' }])
            : answer);
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        table,
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertDoorFirst(result.argvs);
    assertStrictEquals(
        result.stderr,
        'Error: owner job job-stray (running) has not ended;'
            + ' wait for it to end, then rerun\n',
    );
    assertEquals(renderCalls(result.argvs).map((argv) =>
        argv.slice(0, 4)), [
        ['render', 'postgres', 'list', '-o'],
        ['render', 'services', '-o', 'json'],
        ['render', 'jobs', 'list', OWNER_ID],
    ]);
});

// The host step drives production once and cannot be undone
// after the first seed, so an uncommitted edit to it, or to
// the library it sources, never runs: a dirty tree is refused
// once the arguments are read and before any outside call.
// --help still answers on any tree.
Deno.test('the gun refuses a dirty tree before any outside call',
async () => {
    const table = hostStepTable('live').map((answer) =>
        answer.tool === 'git' && answer.argv[0] === 'status'
            ? doorAnswer('?? scratch\n')
            : answer);
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        table,
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertStrictEquals(result.stderr, NOT_CLEAN);
    assertStrictEquals(result.stdout, '');
    assertEquals(result.argvs, [DOOR_ARGV]);
    const help = await renderStubRun(GUN, ['--help'], table);
    assertStrictEquals(help.status, 0, help.stderr);
    assert(help.stdout.startsWith('Usage: ./bin/render-host-step'));
    assertEquals(help.log, []);
});

Deno.test('the gun requires TOKEN and --commit', async () => {
    for (const args of [['rnd_stub'], ['--commit', SHA], []]) {
        const result = await renderStubRun(GUN, args, []);
        assertStrictEquals(result.status, 1);
        assert(result.stderr.includes('Usage: ./bin/render-host-step'));
        assertEquals(result.log, []);
    }
});

Deno.test('the gun reads the job log from the job\'s creation',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        hostStepTable('live'),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertDoorFirst(result.argvs);
    assertEquals(
        renderCalls(result.argvs).filter((argv) => argv[1] === 'logs'),
        [[
            'render', 'logs', '--resources', 'job-1',
            '--start', JOB_LOG_START,
            '--direction', 'forward', '--limit', '100', '-o', 'json',
        ]],
    );
});

// The step committed before its log is read: a log the gun
// cannot use names the job and says the step may have
// committed, so the operator does not read it as a failed step.
const HOST_LOG_FAILURES: readonly {
    readonly name: string;
    readonly stdout: string;
    readonly stderr: string;
    readonly reads: number;
}[] = [
    {
        name: 'that is not JSON',
        stdout: 'not json',
        stderr: 'Error: host-step job job-1 log unreadable',
        reads: 1,
    },
    {
        name: 'without the commit line',
        stdout: JSON.stringify([{ message: '{"step":"inputs"}' }]),
        stderr: 'Error: host-step job job-1 log lacks "step":"commit"'
            + ` after ${JOB_LOG_READS} reads`,
        reads: JOB_LOG_READS,
    },
];

for (const failure of HOST_LOG_FAILURES) {
    Deno.test(`the gun names its job for a log ${failure.name}`,
    async () => {
        const table = hostStepTable('live').map((answer) =>
            answer.tool === 'render' && answer.argv[0] === 'logs'
                ? { ...answer, stdout: failure.stdout }
                : answer);
        const result = await renderStubRun(
            GUN,
            ['rnd_stub', '--commit', SHA],
            table,
        );
        assertStrictEquals(result.status, 1, result.stderr);
        assertDoorFirst(result.argvs);
        assertEquals(
            result.stderr.trimEnd().split('\n').slice(-2),
            [failure.stderr, MAY_HAVE_COMMITTED],
        );
        assertStrictEquals(
            renderCalls(result.argvs)
                .filter((argv) => argv[1] === 'logs').length,
            failure.reads,
        );
    });
}

// The key reaches the render CLI alone, never git, deno, or
// another child, even when the operator's shell exports one of
// its own.
Deno.test('the gun hands the key to render alone', async () => {
    const result = await renderStubRunWithAmbientKey(
        GUN,
        ['rnd_stub', '--commit', SHA],
        hostStepTable('live'),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertDoorFirst(result.argvs);
    assertEquals(
        result.keyHolders,
        renderCalls(result.argvs).map(() => 'render'),
    );
});
