import {
    assert,
    assertEquals,
    assertNotMatch,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { PostgresError } from 'postgres';
import { loginOf, scramVerifier } from '../bin/render-host-step.ts';
import {
    ownerLoginOf,
    readRotationInputs,
    rotationErrorLineOf,
    rotationStatements,
} from '../bin/render-rotate-passwords.ts';
import {
    type ToolAnswer,
    withFailClosedTools,
} from './fixtures/fail-closed-tools.ts';
import {
    type RenderTable,
    renderStubRun,
    renderStubRunWithAmbientKey,
} from './render-stub.ts';

// The rotation's oracle: the program's pure parts, its error
// lines, its run against a closed port, the gun's source and
// its stubbed run, and the image that carries the program.
// Every password here is generated per run and never
// printed; every URL names an .invalid host or that closed
// port.

const OWNER = 'FA_POSTGRES_OWNER_URL';
const PREVIOUS = 'FA_POSTGRES_PREVIOUS_OWNER_URL';
const API = 'FA_POSTGRES_API_URL';
const INPUTS = [OWNER, PREVIOUS, API] as const;

const PAIR_REFUSAL = `${PREVIOUS} differs from ${OWNER}`
    + ' beyond its password';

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

// What a connection, TLS, or driver error can carry: a URL,
// with its login's password in it.
function decoyUrl(): { url: string; parts: string[] } {
    const password = randomHex();
    const host = `${randomHex()}.invalid`;
    return {
        url: `postgres://fusion_angle:${password}@${host}:5432/db`,
        parts: [password, host, 'postgres://', 'fusion_angle'],
    };
}

const OWNER_LOGIN = 'fa_owner_render';
const API_LOGIN = 'fa_api_render';

const API_PROOF = 'DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles r'
    + ' JOIN pg_auth_members m ON m.member = r.oid'
    + ' WHERE r.oid = to_regrole(\'"fa_api_render"\')'
    + ' AND r.rolcanlogin'
    + ' AND m.roleid = to_regrole(\'fa_api\'))'
    + ' THEN RAISE EXCEPTION \'FA_POSTGRES_API_URL login is no'
    + ' fa_api member that can log in\'; END IF; END $$';

Deno.test('rotation statements prove the api login, then set both'
    + ' verifiers', () => {
    const ownerVerifier = shapedVerifier();
    const apiVerifier = shapedVerifier();
    assertEquals(rotationStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier,
        apiVerifier,
    }), [
        API_PROOF,
        `ALTER ROLE "fa_owner_render" PASSWORD '${ownerVerifier}'`,
        'SET LOCAL ROLE fa_owner',
        `ALTER ROLE "fa_api_render" PASSWORD '${apiVerifier}'`,
    ]);
});

Deno.test('rotation statements carry verifiers, never passwords',
async () => {
    const ownerPassword = randomHex();
    const apiPassword = randomHex();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const ownerVerifier = await scramVerifier(ownerPassword, salt);
    const apiVerifier = await scramVerifier(apiPassword, salt);
    const text = rotationStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier,
        apiVerifier,
    }).join('\n');
    assert(text.includes(ownerVerifier));
    assert(text.includes(apiVerifier));
    assert(!text.includes(ownerPassword));
    assert(!text.includes(apiPassword));
});

Deno.test('rotation statements refuse a login or verifier off the'
    + ' pattern', () => {
    const login = 'fa_owner_render"; DROP';
    const verifier = randomHex();
    assertRefusal(() => rotationStatements({
        ownerLogin: login,
        apiLogin: API_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
    }), `${OWNER} login must match ^fa_[a-z0-9_]+$`, [login]);
    assertRefusal(() => rotationStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: login,
        ownerVerifier: shapedVerifier(),
        apiVerifier: shapedVerifier(),
    }), `${API} login must match ^fa_[a-z0-9_]+$`, [login]);
    assertRefusal(() => rotationStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: verifier,
        apiVerifier: shapedVerifier(),
    }), `${OWNER} verifier is not SCRAM-SHA-256`, [verifier]);
    assertRefusal(() => rotationStatements({
        ownerLogin: OWNER_LOGIN,
        apiLogin: API_LOGIN,
        ownerVerifier: shapedVerifier(),
        apiVerifier: verifier,
    }), `${API} verifier is not SCRAM-SHA-256`, [verifier]);
});

function inputValues(): Record<string, string> {
    return {
        [OWNER]: urlOf(OWNER_LOGIN, randomHex()),
        [PREVIOUS]: urlOf(OWNER_LOGIN, randomHex()),
        [API]: urlOf(API_LOGIN, randomHex()),
    };
}

Deno.test('the three rotation inputs come from the environment',
() => {
    const values = inputValues();
    assertEquals(readRotationInputs(reader(values)), {
        ownerUrl: values[OWNER],
        previousOwnerUrl: values[PREVIOUS],
        apiUrl: values[API],
    });
});

Deno.test('each absent rotation input is refused by name', () => {
    for (const absent of INPUTS) {
        for (const missing of [undefined, '']) {
            const values = inputValues();
            const present = INPUTS
                .filter((name) => name !== absent)
                .map((name) => values[name]!);
            if (missing === undefined) {
                delete values[absent];
            } else {
                values[absent] = missing;
            }
            assertRefusal(
                () => readRotationInputs(reader(values)),
                `missing required env ${absent}`,
                present,
            );
        }
    }
    // Read and refused in order: the first absent input is the
    // one named.
    for (const [index, absent] of INPUTS.entries()) {
        const values = inputValues();
        for (const later of INPUTS.slice(index)) {
            delete values[later];
        }
        assertRefusal(
            () => readRotationInputs(reader(values)),
            `missing required env ${absent}`,
            Object.values(values),
        );
    }
});

// The previous owner URL as the owner URL but for its
// password, then changed by `change`.
function previousOf(change: (url: URL) => void): string {
    const url = new URL(urlOf(OWNER_LOGIN, randomHex()));
    change(url);
    return url.href;
}

Deno.test('an owner URL pair that differs beyond the password is'
    + ' refused', () => {
    const changes: readonly ((url: URL) => void)[] = [
        (url) => {
            url.username = 'fa_other_render';
        },
        (url) => {
            url.host = 'other.invalid';
        },
        (url) => {
            url.port = '5433';
        },
        (url) => {
            url.pathname = '/other_database';
        },
        (url) => {
            url.search = 'sslmode=require';
        },
        // An escape outside the password is a difference.
        (url) => {
            url.pathname = '/fusion%5Fangle';
        },
    ];
    for (const change of changes) {
        const ownerPassword = randomHex();
        const ownerUrl = urlOf(OWNER_LOGIN, ownerPassword);
        const previousUrl = previousOf(change);
        const previousPassword = new URL(previousUrl).password;
        assertRefusal(
            () => ownerLoginOf(ownerUrl, previousUrl),
            PAIR_REFUSAL,
            [ownerUrl, previousUrl, ownerPassword, previousPassword],
        );
    }
});

Deno.test('an owner URL pair that differs only in its password is'
    + ' accepted', () => {
    const password = randomHex();
    assertEquals(
        ownerLoginOf(
            urlOf(OWNER_LOGIN, password),
            urlOf(OWNER_LOGIN, randomHex()),
        ),
        { name: OWNER_LOGIN, password },
    );
    assertEquals(
        ownerLoginOf(
            urlOf(OWNER_LOGIN, password),
            urlOf(OWNER_LOGIN, password),
        ),
        { name: OWNER_LOGIN, password },
    );
    // A password's escapes are no difference, on either side.
    const escaped = `${randomHex()}@/`;
    const escapedUrl = urlOf(OWNER_LOGIN, escaped);
    assert(escapedUrl.includes('%40') && escapedUrl.includes('%2F'));
    assertEquals(
        ownerLoginOf(escapedUrl, urlOf(OWNER_LOGIN, randomHex())),
        { name: OWNER_LOGIN, password: escaped },
    );
    assertEquals(
        ownerLoginOf(urlOf(OWNER_LOGIN, password), escapedUrl),
        { name: OWNER_LOGIN, password },
    );
});

Deno.test('a previous owner URL that is not a URL is refused by name',
() => {
    const ownerUrl = urlOf(OWNER_LOGIN, randomHex());
    const value = `${randomHex()} not a url`;
    assertRefusal(
        () => ownerLoginOf(ownerUrl, value),
        `${PREVIOUS} is not a URL`,
        [ownerUrl, value],
    );
});

Deno.test('a refusal naming any rotation variable prints its fixed'
    + ' message', () => {
    const notUrl = assertThrows(
        () => loginOf('not a url', PREVIOUS),
        Error,
    );
    assertEquals(rotationErrorLineOf('inputs', notUrl), {
        level: 'error',
        step: 'inputs',
        message: `${PREVIOUS} is not a URL`,
    });
    const pair = assertThrows(
        () => ownerLoginOf(
            urlOf(OWNER_LOGIN, randomHex()),
            urlOf(API_LOGIN, randomHex()),
        ),
        Error,
    );
    assertEquals(rotationErrorLineOf('inputs', pair), {
        level: 'error',
        step: 'inputs',
        message: PAIR_REFUSAL,
    });
    for (const absent of INPUTS) {
        const values = inputValues();
        delete values[absent];
        const missing = assertThrows(
            () => readRotationInputs(reader(values)),
            Error,
        );
        assertEquals(rotationErrorLineOf('inputs', missing), {
            level: 'error',
            step: 'inputs',
            message: `missing required env ${absent}`,
        });
    }
});

// The gate is the closed set, not the caller's care: a part
// handed its arguments the wrong way round throws a message
// that quotes the URL, and the error line prints none of it.
Deno.test('a login read with swapped arguments prints only the'
    + ' fallback', () => {
    const decoy = decoyUrl();
    const error = assertThrows(() => loginOf(OWNER, decoy.url), Error);
    assert(error.message === `${decoy.url} is not a URL`);
    const line = rotationErrorLineOf('inputs', error);
    assertEquals(line, {
        level: 'error',
        step: 'inputs',
        message: 'rotation failed',
    });
    const text = JSON.stringify(line);
    for (const part of decoy.parts) {
        assert(!text.includes(part));
    }
});

Deno.test('a rotation error prints its kind', () => {
    const message = 'password authentication failed for user'
        + ` "${OWNER_LOGIN}"`;
    const error = new PostgresError({ message, code: '28P01' });
    assertEquals(rotationErrorLineOf('sign in', error), {
        level: 'error',
        step: 'sign in',
        code: '28P01',
        message,
    });
    const decoy = decoyUrl();
    const line = rotationErrorLineOf(
        'connect',
        new Error(`connect failed ${decoy.url}`),
    );
    assertEquals(line, {
        level: 'error',
        step: 'connect',
        message: 'rotation failed',
    });
    const text = JSON.stringify(line);
    for (const part of decoy.parts) {
        assert(!text.includes(part));
    }
});

// The PG* names in bin/build's --allow-env list, which
// postgres.js reads: the rotation runs the same driver.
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
const ROTATE_PASSWORDS_START = 'deno run --frozen --cached-only'
    + ' --config ./host/deno.json'
    + ' --allow-net --allow-env='
    + [...INPUTS, ...buildPgAllowList()].join(',')
    + ' ./host/render-rotate-passwords.ts';

// The start command's own flags, run from the checkout: the
// image's ./host/ is the repository's deno.json and bin/.
function programArgv(): string[] {
    const words = ROTATE_PASSWORDS_START
        .replace('./host/deno.json', './deno.json')
        .replace(
            './host/render-rotate-passwords.ts',
            './bin/render-rotate-passwords.ts',
        )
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

Deno.test('the rotation program prints one error line and no URL'
    + ' when it cannot connect', async () => {
    const passwords = [randomHex(), randomHex(), randomHex()];
    const [ownerPassword, previousPassword, apiPassword] = passwords;
    const logins = [`fa_${randomHex()}`, `fa_${randomHex()}`];
    const [ownerLogin, apiLogin] = logins;
    const closedUrl = (login: string, password: string) =>
        `postgres://${login}:${password}@${CLOSED}/fa_db`;
    // The running deno itself: a bare `deno` would resolve to
    // the tools' recorder, which ./bin/test's --allow-run does not
    // name.
    const result = await withFailClosedTools((tools) => tools.runWith(
        Deno.execPath(),
        programArgv(),
        {
            [OWNER]: closedUrl(ownerLogin!, ownerPassword!),
            [PREVIOUS]: closedUrl(ownerLogin!, previousPassword!),
            [API]: closedUrl(apiLogin!, apiPassword!),
        },
    ));
    assertStrictEquals(result.status, 1);
    // Asked first, as a boolean: no later comparison can then
    // print what the program should never have.
    const printed = result.stdout + result.stderr;
    assert(
        [...passwords, ...logins, CLOSED].every((secret) =>
            !printed.includes(secret)),
        'the program printed a password, a login, or an address',
    );
    assertStrictEquals(result.stdout, '');
    const lines = result.stderr.trimEnd().split('\n');
    assertStrictEquals(lines.length, 1);
    const { at, ...line } = JSON.parse(lines[0]!) as ErrorLine;
    assertEquals(line, {
        level: 'error',
        step: 'connect',
        message: 'rotation failed',
    });
    assert(at !== undefined && !Number.isNaN(Date.parse(at)));
});

// Decision 8 at the entry point: the run checks the pair
// before it connects, and the program prints the refusal as
// one of its own.
Deno.test('the rotation program refuses a mismatched owner URL pair'
    + ' before it connects', async () => {
    const ownerPassword = randomHex();
    const apiPassword = randomHex();
    const ownerUrl = urlOf(OWNER_LOGIN, ownerPassword);
    const previousUrl = previousOf((url) => {
        url.pathname = '/other_database';
    });
    const previousPassword = new URL(previousUrl).password;
    const apiUrl = urlOf(API_LOGIN, apiPassword);
    const result = await withFailClosedTools((tools) => tools.runWith(
        Deno.execPath(),
        programArgv(),
        { [OWNER]: ownerUrl, [PREVIOUS]: previousUrl, [API]: apiUrl },
    ));
    const printed = result.stdout + result.stderr;
    assert(
        [
            ownerPassword,
            previousPassword,
            apiPassword,
            ownerUrl,
            previousUrl,
            apiUrl,
            '.invalid',
        ].every((secret) => !printed.includes(secret)),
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
        message: PAIR_REFUSAL,
    });
    assert(at !== undefined && !Number.isNaN(Date.parse(at)));
});

const ROTATION_COPY = 'COPY --from=builder'
    + ' /srv/bin/render-rotate-passwords.ts ./host/';

function runtimeStage(): string {
    const dockerfile = Deno.readTextFileSync('Dockerfile')
        .replace(/\\\n\s*/g, '');
    return dockerfile.slice(dockerfile.indexOf(' AS runtime'));
}

Deno.test('the image carries the rotation program and still'
    + ' serves', () => {
    const runtime = runtimeStage();
    assert(runtime.includes(ROTATION_COPY));
    assert(runtime.includes('exec ./fusion-angle serve'));
});

Deno.test('the image caches the rotation program\'s dependencies'
    + ' as its runtime user', () => {
    const runtime = runtimeStage();
    const copy = runtime.indexOf(ROTATION_COPY);
    const user = runtime.indexOf('\nUSER deno\n');
    const cache = runtime.indexOf(
        '\nRUN deno cache --frozen --config ./host/deno.json'
            + ' ./host/render-rotate-passwords.ts\n',
    );
    const command = runtime.indexOf('\nCMD ');
    assert(copy >= 0 && user > copy, 'USER deno follows the copy');
    assert(cache > user, 'the cache runs as the runtime user');
    assert(command > cache, 'the cache precedes CMD');
});

Deno.test('the rotation start command runs from the image\'s'
    + ' cache alone', () => {
    const cached = runtimeStage().match(
        /\nRUN deno cache --frozen (--config \S+) (\S+rotate\S+)\n/,
    );
    if (cached === null) {
        throw new Error('the Dockerfile caches no rotation program');
    }
    assert(ROTATE_PASSWORDS_START.startsWith(
        'deno run --frozen --cached-only ',
    ));
    assert(ROTATE_PASSWORDS_START.includes(` ${cached[1]!} `));
    assertStrictEquals(cached[2], './host/render-rotate-passwords.ts');
    assert(ROTATE_PASSWORDS_START.endsWith(` ${cached[2]!}`));
});

const GUN = './bin/render-rotate-passwords';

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

// Render's record of the job's creation opens its log window.
const JOB_CREATED_AT = '2026-11-22T00:00:07.654321Z';

const MAY_HAVE_COMMITTED = 'Error: rotate-passwords job job-1'
    + ' succeeded and may have committed; read everything it'
    + ' printed, any sign-ins included, in its log in the Render'
    + ' dashboard';

// The operator's cue: the job committed, so WEB's window is
// open until its Save and deploy goes live.
const ROTATED_LINE = 'Both passwords are rotated: on WEB, Save and'
    + ` deploy the new ${API} now`;

function rotationTable(deployStatus: string): RenderTable {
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
            [
                'jobs', 'create', OWNER_ID,
                '--start-command', ROTATE_PASSWORDS_START,
            ],
            { id: 'job-1', createdAt: JOB_CREATED_AT },
        ),
        render(['jobs', 'list', OWNER_ID], [
            { id: 'job-1', status: 'succeeded' },
        ]),
        render(['logs'], [{ message: COMMITTED_LINE }]),
    ];
}

// The table with every owner jobs list answering one job in
// STATUS: the refusal reads it as ended or not, and so does
// the wait.
function jobsListing(status: string, id: string): RenderTable {
    return rotationTable('live').map((answer) =>
        answer.tool === 'render' && answer.argv[0] === 'jobs'
            && answer.argv[1] === 'list'
            ? render(answer.argv, [{ id, status }])
            : answer);
}

function renderCalls(
    argvs: readonly (readonly string[])[],
): (readonly string[])[] {
    return argvs.filter((argv) => argv[0] === 'render');
}

Deno.test('the rotation gun deploys the owner and runs its one job'
    + ' at SHA', async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        rotationTable('live'),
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
                '--start-command', ROTATE_PASSWORDS_START,
                '--confirm', '-o', 'json',
            ],
        ],
    );
    assertEquals(
        result.log.filter((line) => line.split(' ').includes(WEB_ID)),
        [],
    );
    assertNotMatch(ROTATE_PASSWORDS_START, /\$/);
    assert(result.stdout.includes(COMMITTED_LINE));
    const rotated = result.stderr.indexOf(ROTATED_LINE);
    assert(rotated >= 0, 'the gun printed no rotated line');
    assert(
        result.stderr.indexOf('Revoke the API key') > rotated,
        'the key revocation follows the rotated line',
    );
});

// WEB takes its new URL from the operator's Save and deploy:
// a deploy by commit would build and could ship code that is
// not live, and a restart takes no saved variable.
Deno.test('the rotation gun never deploys or restarts WEB',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        rotationTable('live'),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(
        renderCalls(result.argvs).filter((argv) =>
            argv.includes(WEB_ID) || argv.includes('restart')),
        [],
    );
    const gun = Deno.readTextFileSync('bin/render-rotate-passwords');
    assertNotMatch(gun, /render restart/);
    assertNotMatch(gun, /\|\| true/);
    const deploy = gun.indexOf('deploy_latest_at "$OWNER_SERVICE_ID"');
    const job = gun.indexOf('render jobs create "$OWNER_SERVICE_ID"');
    assert(deploy >= 0 && job > deploy, 'the owner deploys first');
});

// A job that did not succeed rotated nothing the operator may
// act on: the gun names it and says nothing of WEB.
Deno.test('the rotation gun prints the rotated line only after its'
    + ' job succeeds', async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        jobsListing('failed', 'job-1'),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertDoorFirst(result.argvs);
    assert(result.stderr.endsWith(
        'Error: rotate-passwords job job-1 failed\n',
    ));
    assert(!result.stderr.includes(ROTATED_LINE));
    assertEquals(
        renderCalls(result.argvs).filter((argv) => argv[1] === 'logs'),
        [],
    );
});

// A job never created rotated nothing: a false cue would send
// the operator to deploy WEB with a password Postgres never
// took.
Deno.test('the rotation gun prints no rotated line when its job'
    + ' cannot be created', async () => {
    const table = rotationTable('live').map((answer) =>
        answer.tool === 'render' && answer.argv[0] === 'jobs'
            && answer.argv[1] === 'create'
            ? { ...answer, status: 1, stdout: '' }
            : answer);
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        table,
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertDoorFirst(result.argvs);
    assert(!result.stderr.includes(ROTATED_LINE));
});

// A job that succeeded has committed: a log the gun cannot
// read must not hold WEB's window open, so the cue comes
// first.
Deno.test('the rotation gun prints the rotated line before it'
    + ' reads the log', async () => {
    const table = rotationTable('live').map((answer) =>
        answer.tool === 'render' && answer.argv[0] === 'logs'
            ? { ...answer, stdout: 'not json' }
            : answer);
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        table,
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertDoorFirst(result.argvs);
    const lines = result.stderr.trimEnd().split('\n');
    assertEquals(lines.slice(-2), [
        'Error: rotate-passwords job job-1 log unreadable',
        MAY_HAVE_COMMITTED,
    ]);
    const rotated = lines.indexOf(ROTATED_LINE);
    assert(
        rotated >= 0 && rotated < lines.length - 2,
        'the rotated line precedes the log read\'s failure',
    );
});

Deno.test('the rotation gun refuses a SHA that is not'
    + ' origin/master', async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', 'b'.repeat(40)],
        rotationTable('live'),
    );
    assertStrictEquals(result.status, 1);
    assertDoorFirst(result.argvs);
    assert(result.stderr.includes('Error: SHA is not origin/master'));
    assertEquals(renderCalls(result.argvs), []);
});

Deno.test('the rotation gun runs no job when the owner deploy'
    + ' fails', async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        rotationTable('build_failed'),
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
// rotation whose wait timed out: the gun refuses before it
// deploys or creates a job.
Deno.test('the rotation gun waits out a running owner job',
async () => {
    const result = await renderStubRun(
        GUN,
        ['rnd_stub', '--commit', SHA],
        jobsListing('running', 'job-stray'),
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

// The rotation drives production, so an uncommitted edit to
// it, or to the library it sources, never runs: a dirty tree
// is refused once the arguments are read and before any
// outside call. --help still answers on any tree.
Deno.test('the rotation gun refuses a dirty tree before any'
    + ' outside call', async () => {
    const table = rotationTable('live').map((answer) =>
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
    assert(help.stdout.startsWith(
        'Usage: ./bin/render-rotate-passwords',
    ));
    assertEquals(help.log, []);
});

Deno.test('the rotation gun requires TOKEN and --commit', async () => {
    for (const args of [['rnd_stub'], ['--commit', SHA], []]) {
        const result = await renderStubRun(GUN, args, []);
        assertStrictEquals(result.status, 1);
        assert(result.stderr.includes(
            'Usage: ./bin/render-rotate-passwords',
        ));
        assertEquals(result.log, []);
    }
});

// The key reaches the render CLI alone, never git, deno, or
// another child, even when the operator's shell exports one of
// its own.
Deno.test('the rotation gun hands the key to render alone',
async () => {
    const result = await renderStubRunWithAmbientKey(
        GUN,
        ['rnd_stub', '--commit', SHA],
        rotationTable('live'),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertDoorFirst(result.argvs);
    assertEquals(
        result.keyHolders,
        renderCalls(result.argvs).map(() => 'render'),
    );
});
