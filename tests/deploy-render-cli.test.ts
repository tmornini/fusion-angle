import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    type ToolAnswer,
    withFailClosedTools,
} from './fixtures/fail-closed-tools.ts';
import {
    AMBIENT_KEY,
    type RenderTable,
    renderStubRun,
    renderStubRunWithAmbientKey,
    type StubResult,
} from './render-stub.ts';
import { ROOT_NAME, ROOT_PATH } from '../api/ledger-root.ts';
import { SEED_REVEAL_HEADER } from '../server/seed.ts';

// The one Render deploy, run end to end against stubs that
// answer only this table: every call it makes is recorded,
// and any call the table does not name exits 97 instead of
// reaching a host.

const TOKEN = 'rnd_stub';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const OTHER_SHA = 'fedcba9876543210fedcba9876543210fedcba98';

const WEB = 'srv-web';
const OWNER = 'crn-owner';

// Render expands the `$` in the job, never the local shell.
const WIPE_START = 'env FA_GIT_SHA=$RENDER_GIT_COMMIT'
    + ' ./render-out/fusion-angle wipe';
const SEED_START = 'env FA_GIT_SHA=$RENDER_GIT_COMMIT'
    + ' ./render-out/fusion-angle seed --mock-data';

const ROOT = ROOT_PATH + ROOT_NAME;
const ROOT_FIELDS = {
    at: '2026-11-22T00:00:00.000Z',
    level: 'info',
    message: 'seeded',
    gitSha: SHA,
    mode: 'mock-data',
    root: ROOT,
    pairHash: 'ab'.repeat(32),
};
const ROOT_LINE = JSON.stringify(ROOT_FIELDS);
const SIGN_IN = 'ada@stub.test\tstub-password';

const LEFT_OFF = 'Error: auto-deploy left off on both services;'
    + ' turn it on with ./bin/deploy --render TOKEN --auto-deploy on';

const MAYBE_OFF = 'Error: auto-deploy may be off on either service;'
    + ' turn it on with ./bin/deploy --render TOKEN --auto-deploy on';

// Once the wipe job exists, the fix for any failure is the
// same command again.
const RERUN = 'Error: the database may be wiped; rerun ./bin/deploy'
    + ` --render TOKEN --commit ${SHA} --postgres mock-data`;

const POSTGRES_ARGS = [
    '--render', TOKEN, '--commit', SHA, '--postgres', 'mock-data',
];
const COMMIT_ARGS = ['--render', TOKEN, '--commit', SHA];

// Not 1, so a deploy that passes the CLI's status through
// cannot pass for one that exits 1 by name.
const CLI_FAILED_STATUS = 2;

function render(
    argv: readonly string[],
    stdout: unknown,
): ToolAnswer {
    return {
        tool: 'render',
        argv,
        status: 0,
        stdout: JSON.stringify(stdout),
    };
}

function curl(url: string, stdout: string): ToolAnswer {
    return { tool: 'curl', argv: [url], status: 0, stdout };
}

type ServiceRow = {
    readonly id: string;
    readonly name: string;
    readonly type: string;
};

const WEB_ROW: ServiceRow = {
    id: WEB, name: 'web', type: 'web_service',
};
const OWNER_ROW: ServiceRow = {
    id: OWNER, name: 'owner', type: 'cron_job',
};

function discovery(services: readonly ServiceRow[]): ToolAnswer[] {
    return [
        render(['postgres', 'list', '-o', 'json'], [{
            postgres: {
                id: 'dpg-stub',
                name: 'db',
                owner: { id: 'tea-stub' },
            },
        }]),
        render(['services', '-o', 'json'], services.map((row) => ({
            service: {
                ...row,
                serviceDetails: { runtime: 'docker' },
            },
        }))),
    ];
}

const GUARD: ToolAnswer = {
    tool: 'git',
    argv: ['ls-remote', 'origin', 'refs/heads/master'],
    status: 0,
    stdout: `${SHA}\trefs/heads/master\n`,
};

// `render services update -o json` answers the service
// under `data`: CLI v2.40.0, measured 2026-12-02.
function autoDeploy(
    id: string,
    flag: 'false' | 'true',
    returned: Readonly<Record<string, string>>,
): ToolAnswer {
    return render(
        ['services', 'update', id, `--auto-deploy=${flag}`],
        { data: { id, ...returned } },
    );
}

const AUTO_DEPLOY: readonly ToolAnswer[] = [
    autoDeploy(WEB, 'false', { autoDeployTrigger: 'off' }),
    autoDeploy(OWNER, 'false', { autoDeployTrigger: 'off' }),
    autoDeploy(WEB, 'true', { autoDeployTrigger: 'commit' }),
    autoDeploy(OWNER, 'true', { autoDeployTrigger: 'commit' }),
];

// A deploy is created, then its service's deploys are listed
// until it ends: the CLI's own --wait has no bound.
function deployAt(id: string, deployId: string): ToolAnswer {
    return render(
        ['deploys', 'create', id, '--commit', SHA],
        { id: deployId, status: 'created' },
    );
}

// Render refuses a cron job a deploy by commit (`cannot
// deploy cron job service … by commit reference ID`, CLI
// v2.40.0, measured 2026-12-02), so the owner deploys its
// latest commit, and its deploy's row must name SHA.
function deployLatest(id: string, deployId: string): ToolAnswer {
    return render(
        ['deploys', 'create', id, '--confirm'],
        { id: deployId, status: 'created', commit: { id: SHA } },
    );
}

function deploysOf(
    id: string,
    deployId: string,
    status: string,
    commit: string | null = SHA,
): ToolAnswer {
    const named = commit === null ? {} : { commit: { id: commit } };
    return render(['deploys', 'list', id], [
        { deploy: { id: deployId, status, ...named } },
        { deploy: { id: 'dep-older', status: 'deactivated' } },
    ]);
}

const DEPLOYS: readonly ToolAnswer[] = [
    deployLatest(OWNER, 'dep-owner'),
    deploysOf(OWNER, 'dep-owner', 'live'),
    deployAt(WEB, 'dep-web'),
    deploysOf(WEB, 'dep-web', 'live'),
];

// Render's own record of when each job was created, as the
// API writes it: the log window starts there, to the second,
// whatever the laptop's clock reads.
const WIPE_CREATED_AT = '2026-11-22T00:00:01.25Z';
const SEED_CREATED_AT = '2026-11-22T00:00:07.654321Z';
const SEED_LOG_START = '2026-11-22T00:00:07Z';

function jobCreate(
    start: string,
    jobId: string,
    createdAt: string,
): ToolAnswer {
    return render(
        ['jobs', 'create', OWNER, '--start-command', start],
        { id: jobId, createdAt },
    );
}

function jobs(wipe: string, seed: string): ToolAnswer {
    return render(['jobs', 'list', OWNER], [
        { id: 'job-wipe', status: wipe },
        { id: 'job-seed', status: seed },
    ]);
}

function seedLog(lines: readonly string[]): ToolAnswer {
    return render(
        ['logs', '--resources', 'job-seed'],
        lines.map((message) => ({ message })),
    );
}

const SEED_LOG_LINES = [SEED_REVEAL_HEADER, '', SIGN_IN, ROOT_LINE];

// Render may serve a finished job's last lines late: the seed
// log is read at most this many times, this many seconds apart.
const JOB_LOG_READS = 12;
const JOB_LOG_POLL_SEC = 5;

const SLEEP: ToolAnswer = {
    tool: 'sleep',
    argv: [String(JOB_LOG_POLL_SEC)],
    status: 0,
    stdout: '',
};

const JOBS: readonly ToolAnswer[] = [
    jobCreate(WIPE_START, 'job-wipe', WIPE_CREATED_AT),
    jobCreate(SEED_START, 'job-seed', SEED_CREATED_AT),
    jobs('succeeded', 'succeeded'),
    seedLog(SEED_LOG_LINES),
    SLEEP,
];

const APEXES = ['fusionangle.com', 'fusionangle.ai'];

function statusBody(sha: string): string {
    return JSON.stringify({
        'git-sha': sha,
        up: true,
        components: { api: 'up' },
    });
}

function probes(): ToolAnswer[] {
    return [
        ...APEXES.flatMap((host) => [
            curl(`https://${host}/`, '200'),
            curl(`https://${host}/landing/index.html`, '200'),
            curl(`https://${host}/api/organizations`, '401'),
            curl(`https://${host}/status`, `${statusBody(SHA)}\n200`),
            curl(`https://www.${host}/`, `301 https://${host}/`),
        ]),
    ];
}

// Render stops a web service's old instance some time after
// its deploy goes live, and a host may answer from it until
// then: /status is read at most this many times, this many
// seconds apart, until it names the build.
const STATUS_READS = 24;
const STATUS_POLL_SEC = 5;
const STATUS_URL = 'https://fusionangle.com/status';
const STATUS_CALL = `curl ${STATUS_URL}`;
const STATUS_SLEEP_CALL = `sleep ${STATUS_POLL_SEC}`;

function statusNaming(sha: string): ToolAnswer {
    return curl(STATUS_URL, `${statusBody(sha)}\n200`);
}

const POSTGRES_TABLE: RenderTable = [
    GUARD,
    ...discovery([WEB_ROW, OWNER_ROW]),
    ...AUTO_DEPLOY,
    ...DEPLOYS,
    ...JOBS,
    ...probes(),
];

const COMMIT_TABLE: RenderTable = [
    GUARD,
    ...discovery([WEB_ROW, OWNER_ROW]),
    ...DEPLOYS,
    ...probes(),
];

// The table with `replacing`'s answer in place of the one
// for the same call.
function answering(
    table: RenderTable,
    replacing: ToolAnswer,
): RenderTable {
    const key = JSON.stringify([replacing.tool, ...replacing.argv]);
    let found = false;
    const replaced = table.map((answer) => {
        if (JSON.stringify([answer.tool, ...answer.argv]) !== key) {
            return answer;
        }
        found = true;
        return replacing;
    });
    assert(found, `no answer ${key} to replace`);
    return replaced;
}

// Every form of ./bin/deploy asks the tree first, at its
// own door (bin/clean-tree-lib). The stubbed git answers
// that one question clean, so a run goes on to its table.
const CLEAN_TREE: ToolAnswer = {
    tool: 'git',
    argv: ['status', '--porcelain', '--untracked-files=normal'],
    status: 0,
    stdout: '',
};
const CLEAN_TREE_CALL =
    'git status --porcelain --untracked-files=normal';

function deployRun(
    args: readonly string[],
    table: RenderTable,
): Promise<StubResult> {
    return renderStubRun(
        './bin/deploy', [...args], [CLEAN_TREE, ...table],
    );
}

const DISCOVERY_CALLS = [
    'render postgres list -o json',
    'render services -o json',
];

function autoDeployCall(id: string, flag: 'false' | 'true'): string {
    return `render services update ${id} --auto-deploy=${flag}`
        + ' --confirm -o json';
}

function deployCall(id: string): string {
    return `render deploys create ${id} --commit ${SHA}`
        + ' --confirm -o json';
}

function deployLatestCall(id: string): string {
    return `render deploys create ${id} --confirm -o json`;
}

function deploysListCall(id: string): string {
    return `render deploys list ${id} -o json`;
}

function jobCreateCall(start: string): string {
    return `render jobs create ${OWNER} --start-command ${start}`
        + ' --confirm -o json';
}

const JOBS_LIST_CALL = `render jobs list ${OWNER} -o json`;
const SEED_LOG_CALL = 'render logs --resources job-seed';
const SLEEP_CALL = `sleep ${JOB_LOG_POLL_SEC}`;

// A succeeded seed whose log the command could not read whole
// has most likely committed: the line says so and where its
// sign-ins are.
const SEED_MAY_HAVE_COMMITTED = 'Error: seed job job-seed succeeded'
    + ' and may have committed; read everything it printed, any'
    + ' sign-ins included, in its log in the Render dashboard';

const PROBE_CALLS = APEXES.map((host) => `curl https://${host}/`);
const LAST_PROBE_CALL = 'curl https://www.fusionangle.ai/';

// A call is `step` when its line is the step's words,
// perhaps followed by more.
function isStep(line: string, step: string): boolean {
    return line === step || line.startsWith(`${step} `);
}

// Each step, by the start of its line, appears in the log in
// this order; other calls may fall between them.
function assertInOrder(
    log: readonly string[],
    steps: readonly string[],
): void {
    let from = 0;
    for (const step of steps) {
        const at = log.findIndex((line, index) =>
            index >= from && isStep(line, step));
        assert(at >= 0, `${step} missing after call ${from}\n`
            + log.join('\n'));
        from = at + 1;
    }
}

function linesHolding(
    log: readonly string[],
    word: string,
): string[] {
    return log.filter((line) => line.includes(word));
}

// The last call recorded is `step`, by the start of its line.
function assertLastCall(
    log: readonly string[],
    step: string,
): void {
    const last = log[log.length - 1] ?? '';
    assert(isStep(last, step), `last call ${last}, not ${step}`);
}

function lastLine(text: string): string {
    const lines = text.trimEnd().split('\n');
    return lines[lines.length - 1] ?? '';
}

function jobStartCommands(result: StubResult): string[] {
    return result.argvs
        .filter((argv) => argv[0] === 'render'
            && argv[1] === 'jobs' && argv[2] === 'create')
        .map((argv) => {
            const at = argv.indexOf('--start-command');
            return argv[at + 1] ?? '';
        });
}

// No secret reaches a command line, the output, or a child
// other than the render CLI.
function assertTokenHidden(result: StubResult): void {
    for (const argv of result.argvs) {
        assert(!argv.includes(TOKEN), argv.join(' '));
    }
    assert(!result.stdout.includes(TOKEN), 'token on stdout');
    assert(!result.stderr.includes(TOKEN), 'token on stderr');
    // Every render call, and nothing else (curl, git), sees
    // the key in its environment.
    const renderCalls = result.log.filter((line) =>
        line.startsWith('render '));
    assertEquals(
        result.keyHolders,
        renderCalls.map(() => 'render'),
    );
}

Deno.test('deploy --postgres orders the deploy by build',
async () => {
    const result = await deployRun(POSTGRES_ARGS, POSTGRES_TABLE);
    assertStrictEquals(result.status, 0, result.stderr);
    assertInOrder(result.log, [
        'git ls-remote origin refs/heads/master',
        ...DISCOVERY_CALLS,
        JOBS_LIST_CALL,
        autoDeployCall(WEB, 'false'),
        autoDeployCall(OWNER, 'false'),
        deployLatestCall(OWNER),
        deploysListCall(OWNER),
        jobCreateCall(WIPE_START),
        JOBS_LIST_CALL,
        jobCreateCall(SEED_START),
        JOBS_LIST_CALL,
        SEED_LOG_CALL,
        deployCall(WEB),
        deploysListCall(WEB),
        ...PROBE_CALLS,
        LAST_PROBE_CALL,
        autoDeployCall(WEB, 'true'),
        autoDeployCall(OWNER, 'true'),
    ]);
    assertEquals(jobStartCommands(result), [WIPE_START, SEED_START]);
    for (const word of ['restart', 'migrate', 'check']) {
        assertEquals(linesHolding(result.log, word), []);
    }
    assertEquals(
        result.log.filter((line) =>
            line.startsWith(`render jobs create ${WEB}`)),
        [],
    );
    assertTokenHidden(result);
});

// An operator's shell may export a Render key of its own: it
// reaches no child, and the command's own key reaches render
// alone.
Deno.test('deploy --postgres hands an ambient key to no child',
async () => {
    const result = await renderStubRunWithAmbientKey(
        './bin/deploy',
        POSTGRES_ARGS,
        [CLEAN_TREE, ...POSTGRES_TABLE],
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertTokenHidden(result);
    assert(!result.stdout.includes(AMBIENT_KEY), 'ambient on stdout');
    assert(!result.stderr.includes(AMBIENT_KEY), 'ambient on stderr');
});

Deno.test('deploy --postgres prints the root and sign-ins',
async () => {
    const result = await deployRun(POSTGRES_ARGS, POSTGRES_TABLE);
    assertStrictEquals(result.status, 0, result.stderr);
    assertInOrder(result.stdout.split('\n'), [
        `${WEB} auto-deploy off`,
        `${OWNER} auto-deploy off`,
        ROOT_LINE,
        SEED_REVEAL_HEADER,
        SIGN_IN,
        `${WEB} auto-deploy commit`,
        `${OWNER} auto-deploy commit`,
    ]);
    assertMatch(lastLine(result.stderr), /^Revoke the API key at /);
    assertNotMatch(result.stderr, /auto-deploy left off/);
});

Deno.test('deploy --postgres turns auto-deploy on last',
async () => {
    const result = await deployRun(POSTGRES_ARGS, POSTGRES_TABLE);
    assertStrictEquals(result.status, 0, result.stderr);
    const updates = result.log.filter((line) =>
        line.startsWith('render services update'));
    assertEquals(updates, [
        autoDeployCall(WEB, 'false'),
        autoDeployCall(OWNER, 'false'),
        autoDeployCall(WEB, 'true'),
        autoDeployCall(OWNER, 'true'),
    ]);
    const firstOn = result.log.indexOf(autoDeployCall(WEB, 'true'));
    const lastProbe = result.log.findIndex((line) =>
        isStep(line, LAST_PROBE_CALL));
    assert(lastProbe >= 0, 'last probe missing');
    assertStrictEquals(lastProbe, firstOn - 1);
});

// A deploys list the command cannot read stops it, naming
// what it lacks, rather than waiting out its bound.
const DEPLOY_LIST_REFUSALS: readonly {
    readonly name: string;
    readonly stdout: string;
    readonly says: string;
}[] = [
    { name: 'that is not JSON', stdout: 'not json', says: 'is not JSON' },
    {
        name: 'that is not an array',
        stdout: JSON.stringify({ deploy: { id: 'dep-owner' } }),
        says: 'is not an array',
    },
    {
        name: 'with a row that has no id',
        stdout: JSON.stringify([{ deploy: { status: 'live' } }]),
        says: 'has a row with no id',
    },
    {
        name: 'giving the deploy no status',
        stdout: JSON.stringify([{ deploy: { id: 'dep-owner' } }]),
        says: 'gives dep-owner no status',
    },
];

type Failure = {
    readonly name: string;
    readonly table: RenderTable;
    readonly stderr: RegExp;
    readonly lastCall: string;
    readonly wiped: boolean;
};

const POSTGRES_FAILURES: readonly Failure[] = [
    {
        name: 'an owner deploy that ends build_failed',
        table: answering(
            POSTGRES_TABLE,
            deploysOf(OWNER, 'dep-owner', 'build_failed'),
        ),
        stderr: /owner deploy dep-owner of crn-owner ended build_failed/,
        lastCall: deploysListCall(OWNER),
        wiped: false,
    },
    {
        name: 'an owner deploy of another commit',
        table: answering(
            POSTGRES_TABLE,
            deploysOf(OWNER, 'dep-owner', 'live', OTHER_SHA),
        ),
        stderr: new RegExp(
            'Error: owner deploy dep-owner list on crn-owner gives'
                + ` dep-owner commit ${OTHER_SHA}, not ${SHA}\n`,
        ),
        lastCall: deploysListCall(OWNER),
        wiped: false,
    },
    {
        name: 'an owner deploy that names no commit',
        table: answering(
            POSTGRES_TABLE,
            deploysOf(OWNER, 'dep-owner', 'live', null),
        ),
        stderr: new RegExp(
            'Error: owner deploy dep-owner list on crn-owner gives'
                + ' dep-owner no commit\n',
        ),
        lastCall: deploysListCall(OWNER),
        wiped: false,
    },
    {
        name: 'an owner deploy the CLI refuses',
        table: answering(POSTGRES_TABLE, {
            ...deployLatest(OWNER, 'dep-owner'),
            status: CLI_FAILED_STATUS,
        }),
        stderr: /owner deploy of crn-owner at [0-9a-f]{40} failed/,
        lastCall: deployLatestCall(OWNER),
        wiped: false,
    },
    ...['', 'not json'].map((stdout): Failure => ({
        name: `an owner deploy answering ${JSON.stringify(stdout)}`,
        table: answering(POSTGRES_TABLE, {
            ...deployLatest(OWNER, 'dep-owner'),
            stdout,
        }),
        stderr: /owner deploy create on crn-owner answered no id/,
        lastCall: deployLatestCall(OWNER),
        wiped: false,
    })),
    {
        name: 'an owner deploy list the CLI refuses',
        table: answering(POSTGRES_TABLE, {
            ...deploysOf(OWNER, 'dep-owner', 'live'),
            status: CLI_FAILED_STATUS,
        }),
        stderr: /owner deploy dep-owner list on crn-owner failed/,
        lastCall: deploysListCall(OWNER),
        wiped: false,
    },
    ...DEPLOY_LIST_REFUSALS.map((refusal): Failure => ({
        name: `an owner deploy list ${refusal.name}`,
        table: answering(POSTGRES_TABLE, {
            ...deploysOf(OWNER, 'dep-owner', 'live'),
            stdout: refusal.stdout,
        }),
        stderr: new RegExp(
            `Error: owner deploy dep-owner list on crn-owner`
                + ` ${refusal.says}\n`,
        ),
        lastCall: deploysListCall(OWNER),
        wiped: false,
    })),
    {
        name: 'a failed wipe job',
        table: answering(POSTGRES_TABLE, jobs('failed', 'succeeded')),
        stderr: /wipe job job-wipe failed/,
        lastCall: JOBS_LIST_CALL,
        wiped: true,
    },
    {
        name: 'a failed seed job',
        table: answering(POSTGRES_TABLE, jobs('succeeded', 'failed')),
        stderr: /seed job job-seed failed/,
        lastCall: JOBS_LIST_CALL,
        wiped: true,
    },
    {
        name: 'a seed log without the root line',
        table: answering(
            POSTGRES_TABLE,
            seedLog([SEED_REVEAL_HEADER, '', SIGN_IN]),
        ),
        stderr: /seed job job-seed .*\/migrations\/0000-root/,
        lastCall: SEED_LOG_CALL,
        wiped: true,
    },
    {
        name: 'a root line naming another build',
        table: answering(POSTGRES_TABLE, seedLog([
            SEED_REVEAL_HEADER, '', SIGN_IN,
            JSON.stringify({ ...ROOT_FIELDS, gitSha: OTHER_SHA }),
        ])),
        stderr: new RegExp(
            'seed job job-seed root line does not name'
            + ` gitSha ${SHA} and mode mock-data`,
        ),
        lastCall: SEED_LOG_CALL,
        wiped: true,
    },
    {
        name: 'a root line naming another mode',
        table: answering(POSTGRES_TABLE, seedLog([
            SEED_REVEAL_HEADER, '', SIGN_IN,
            JSON.stringify({ ...ROOT_FIELDS, mode: 'bootstrap' }),
        ])),
        stderr: new RegExp(
            'seed job job-seed root line does not name'
            + ` gitSha ${SHA} and mode mock-data`,
        ),
        lastCall: SEED_LOG_CALL,
        wiped: true,
    },
    {
        name: 'a seed job created with no time',
        table: answering(
            POSTGRES_TABLE,
            render(
                ['jobs', 'create', OWNER, '--start-command', SEED_START],
                { id: 'job-seed' },
            ),
        ),
        stderr: /seed job job-seed create answer has no createdAt/,
        lastCall: JOBS_LIST_CALL,
        wiped: true,
    },
    {
        name: 'a web deploy that ends update_failed',
        table: answering(
            POSTGRES_TABLE,
            deploysOf(WEB, 'dep-web', 'update_failed'),
        ),
        stderr: /web deploy dep-web of srv-web ended update_failed/,
        lastCall: deploysListCall(WEB),
        wiped: true,
    },
    {
        name: 'a probe answering 500',
        table: answering(
            POSTGRES_TABLE,
            curl('https://fusionangle.com/', '500'),
        ),
        stderr: /fusionangle\.com\/ returned 500, expected 200/,
        lastCall: 'curl https://fusionangle.com/',
        wiped: true,
    },
    {
        name: 'a probe that cannot connect',
        table: answering(POSTGRES_TABLE, {
            ...curl('https://fusionangle.com/', ''),
            status: CLI_FAILED_STATUS,
        }),
        stderr: /probe of https:\/\/fusionangle\.com\/ failed/,
        lastCall: 'curl https://fusionangle.com/',
        wiped: true,
    },
];

for (const failure of POSTGRES_FAILURES) {
    Deno.test(`deploy --postgres stops at ${failure.name}`,
    async () => {
        const result = await deployRun(POSTGRES_ARGS, failure.table);
        assertStrictEquals(result.status, 1, result.stderr);
        assertMatch(result.stderr, failure.stderr);
        assertLastCall(result.log, failure.lastCall);
        assertEquals(
            linesHolding(result.log, '--auto-deploy=true'),
            [],
        );
        const lines = result.stderr.trimEnd().split('\n');
        assertStrictEquals(lines[lines.length - 1], LEFT_OFF);
        if (failure.wiped) {
            assertStrictEquals(lines[lines.length - 2], RERUN);
        } else {
            assertNotMatch(result.stderr, /may be wiped/);
        }
        assertTokenHidden(result);
    });
}

// The window starts at Render's record of the job's creation,
// so a laptop clock ahead of Render's cannot open it after the
// job's first lines.
Deno.test('deploy --postgres reads the seed log from its job\'s'
    + ' creation', async () => {
    const result = await deployRun(POSTGRES_ARGS, POSTGRES_TABLE);
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(
        result.argvs.filter((argv) => argv[1] === 'logs'),
        [[
            'render', 'logs', '--resources', 'job-seed',
            '--start', SEED_LOG_START,
            '--direction', 'forward', '--limit', '100', '-o', 'json',
        ]],
    );
});

function seedLogReads(log: readonly string[]): string[] {
    return log.filter((line) =>
        isStep(line, SEED_LOG_CALL) || line === SLEEP_CALL);
}

// A log that is empty at first, then lacks the root line, then
// holds it: each read waits the interval, and the third prints
// the root and the sign-ins.
Deno.test('deploy --postgres finds a root line on a later read',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...seedLog([]),
            then: [
                seedLog([SEED_REVEAL_HEADER, '', SIGN_IN]),
                seedLog(SEED_LOG_LINES),
            ],
        }),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(seedLogReads(result.log).map((line) =>
        line === SLEEP_CALL ? line : SEED_LOG_CALL), [
        SEED_LOG_CALL, SLEEP_CALL,
        SEED_LOG_CALL, SLEEP_CALL,
        SEED_LOG_CALL,
    ]);
    assertInOrder(result.stdout.split('\n'), [
        ROOT_LINE,
        SEED_REVEAL_HEADER,
        SIGN_IN,
    ]);
    assertNotMatch(result.stderr, /may be wiped/);
});

// The reads end: the last one exits 1 naming the job, says the
// seed may have committed, and says where its sign-ins are.
Deno.test('deploy --postgres reads a seed log a bounded number of'
    + ' times', async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(
            POSTGRES_TABLE,
            seedLog([SEED_REVEAL_HEADER, '', SIGN_IN]),
        ),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    const reads = seedLogReads(result.log);
    assertStrictEquals(
        reads.filter((line) => line !== SLEEP_CALL).length,
        JOB_LOG_READS,
    );
    assertStrictEquals(
        reads.filter((line) => line === SLEEP_CALL).length,
        JOB_LOG_READS - 1,
    );
    assertLastCall(result.log, SEED_LOG_CALL);
    const lines = result.stderr.trimEnd().split('\n');
    assertEquals(lines.slice(-4), [
        'Error: seed job job-seed log lacks'
            + ` "root":${JSON.stringify(ROOT)}`
            + ` after ${JOB_LOG_READS} reads`,
        SEED_MAY_HAVE_COMMITTED,
        RERUN,
        LEFT_OFF,
    ]);
});

function statusReads(log: readonly string[]): string[] {
    return log
        .filter((line) =>
            isStep(line, STATUS_CALL) || line === STATUS_SLEEP_CALL)
        .map((line) =>
            line === STATUS_SLEEP_CALL ? line : STATUS_CALL);
}

// A host that still answers from the build before, twice, then
// from this one: each read waits the interval, and the pages
// are probed only once /status names the build.
Deno.test('deploy --postgres waits for /status to name the build',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...statusNaming(OTHER_SHA),
            then: [statusNaming(OTHER_SHA), statusNaming(SHA)],
        }),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(statusReads(result.log), [
        STATUS_CALL, STATUS_SLEEP_CALL,
        STATUS_CALL, STATUS_SLEEP_CALL,
        STATUS_CALL,
    ]);
    assertInOrder(result.log, [
        deploysListCall(WEB),
        STATUS_CALL,
        STATUS_CALL,
        STATUS_CALL,
        ...PROBE_CALLS,
        LAST_PROBE_CALL,
        autoDeployCall(WEB, 'true'),
    ]);
    assert(result.stdout.includes(
        `fusionangle.com /status 200 ${SHA}`,
    ));
});

// The reads end: the last one exits 1 naming the host, the
// build it names, the build expected, and the reads made.
Deno.test('deploy --postgres reads /status a bounded number of'
    + ' times', async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, statusNaming(OTHER_SHA)),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    const reads = statusReads(result.log);
    assertStrictEquals(
        reads.filter((line) => line === STATUS_CALL).length,
        STATUS_READS,
    );
    assertStrictEquals(
        reads.filter((line) => line === STATUS_SLEEP_CALL).length,
        STATUS_READS - 1,
    );
    assertLastCall(result.log, STATUS_CALL);
    assertEquals(linesHolding(result.log, '--auto-deploy=true'), []);
    const lines = result.stderr.trimEnd().split('\n');
    assertEquals(lines.slice(-3), [
        `Error: fusionangle.com/status names ${OTHER_SHA},`
            + ` expected ${SHA} after ${STATUS_READS} reads`,
        RERUN,
        LEFT_OFF,
    ]);
});

Deno.test('deploy --postgres refuses a SHA unlike'
    + ' origin/master', async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...GUARD,
            stdout: `${OTHER_SHA}\trefs/heads/master\n`,
        }),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(result.stderr, /SHA is not origin\/master/);
    assertEquals(result.log, [
        CLEAN_TREE_CALL,
        'git ls-remote origin refs/heads/master',
    ]);
    assertNotMatch(result.stderr, /auto-deploy/);
    assertNotMatch(result.stderr, /may be wiped/);
});

Deno.test('deploy --postgres names a failed ls-remote',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...GUARD,
            status: CLI_FAILED_STATUS,
        }),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(result.stderr, /git ls-remote origin failed/);
    assertEquals(result.log, [
        CLEAN_TREE_CALL,
        'git ls-remote origin refs/heads/master',
    ]);
    assertNotMatch(result.stderr, /auto-deploy/);
    assertNotMatch(result.stderr, /may be wiped/);
});

const CRON_REFUSALS: readonly {
    readonly name: string;
    readonly services: readonly ServiceRow[];
    readonly stderr: RegExp;
}[] = [
    {
        name: 'no cron job service',
        services: [WEB_ROW],
        stderr: /expected exactly one cron job service, found 0\n/,
    },
    {
        name: 'two cron job services',
        services: [
            WEB_ROW,
            { ...OWNER_ROW, id: 'crn-a', name: 'owner-a' },
            { ...OWNER_ROW, id: 'crn-b', name: 'owner-b' },
        ],
        stderr: new RegExp(
            'expected exactly one cron job service, found 2\n'
            + '  owner-a \\(crn-a\\)\n'
            + '  owner-b \\(crn-b\\)\n',
        ),
    },
];

for (const refusal of CRON_REFUSALS) {
    Deno.test(`deploy --postgres refuses ${refusal.name}`,
    async () => {
        const result = await deployRun(POSTGRES_ARGS, [
            GUARD,
            ...discovery(refusal.services),
            ...AUTO_DEPLOY,
            ...DEPLOYS,
        ]);
        assertStrictEquals(result.status, 1, result.stderr);
        assertMatch(result.stderr, refusal.stderr);
        assertEquals(result.log, [
            CLEAN_TREE_CALL,
            'git ls-remote origin refs/heads/master',
            ...DISCOVERY_CALLS,
        ]);
        assertNotMatch(result.stderr, /auto-deploy/);
        assertNotMatch(result.stderr, /may be wiped/);
    });
}

// The owner service's jobs with `rows` beside this run's.
function ownerJobs(
    rows: readonly Readonly<Record<string, string>>[],
): ToolAnswer {
    return render(['jobs', 'list', OWNER], [
        ...rows,
        { id: 'job-wipe', status: 'succeeded' },
        { id: 'job-seed', status: 'succeeded' },
    ]);
}

// A job still running on the owner service (a seed whose wait
// timed out, say) could commit after this run's wipe; until
// it ends, nothing changes. Only succeeded, failed, and
// canceled have ended; any other status, or none, has not.
const RUNNING_JOBS: readonly {
    readonly name: string;
    readonly row: Readonly<Record<string, string>>;
    readonly shown: string;
}[] = [
    {
        name: 'running',
        row: { id: 'job-stray', status: 'running' },
        shown: 'running',
    },
    {
        name: 'pending',
        row: { id: 'job-stray', status: 'pending' },
        shown: 'pending',
    },
    {
        name: 'of an unknown status',
        row: { id: 'job-stray', status: 'suspended' },
        shown: 'suspended',
    },
    {
        name: 'with no status',
        row: { id: 'job-stray' },
        shown: 'no status',
    },
];

for (const running of RUNNING_JOBS) {
    Deno.test(`deploy --postgres waits out an owner job ${running.name}`,
    async () => {
        const result = await deployRun(
            POSTGRES_ARGS,
            answering(POSTGRES_TABLE, ownerJobs([running.row])),
        );
        assertStrictEquals(result.status, 1, result.stderr);
        assertStrictEquals(
            lastLine(result.stderr),
            `Error: owner job job-stray (${running.shown}) has not`
                + ' ended; wait for it to end, then rerun',
        );
        assertEquals(result.log, [
            CLEAN_TREE_CALL,
            'git ls-remote origin refs/heads/master',
            ...DISCOVERY_CALLS,
            JOBS_LIST_CALL,
        ]);
        assertNotMatch(result.stderr, /may be wiped|auto-deploy/);
    });
}

Deno.test('deploy --postgres passes owner jobs that ended',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, ownerJobs([
            { id: 'job-old-failed', status: 'failed' },
            { id: 'job-old-canceled', status: 'canceled' },
        ])),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(jobStartCommands(result), [WIPE_START, SEED_START]);
});

// A half-applied off still says what to run.
Deno.test('deploy --postgres names a failed auto-deploy off',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...autoDeploy(OWNER, 'false', { autoDeployTrigger: 'off' }),
            status: CLI_FAILED_STATUS,
        }),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(result.stderr, /auto-deploy off of crn-owner failed/);
    assertLastCall(result.log, autoDeployCall(OWNER, 'false'));
    assertEquals(linesHolding(result.log, 'deploys create'), []);
    assertStrictEquals(lastLine(result.stderr), MAYBE_OFF);
    assertNotMatch(result.stderr, /may be wiped/);
});

// Past the probes the database is seeded and served: only
// auto-deploy is left to set, and the command says so.
Deno.test('deploy --postgres names a failed auto-deploy on',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(
            POSTGRES_TABLE,
            autoDeploy(WEB, 'true', { autoDeployTrigger: 'checksPass' }),
        ),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(
        result.stderr,
        /srv-web autoDeployTrigger is checksPass, expected commit/,
    );
    assertLastCall(result.log, autoDeployCall(WEB, 'true'));
    assertStrictEquals(lastLine(result.stderr), MAYBE_OFF);
    assertNotMatch(result.stderr, /may be wiped/);
});

Deno.test('deploy --render traps INT and TERM', () => {
    const src = Deno.readTextFileSync('bin/deploy');
    const exitTrap = src.indexOf('trap on_render_exit EXIT');
    const intTrap = src.indexOf("trap 'exit 130' INT");
    const termTrap = src.indexOf("trap 'exit 143' TERM");
    const firstUpdate = src.indexOf('set_auto_deploy off');
    assert(exitTrap >= 0, 'EXIT trap missing');
    assert(intTrap > exitTrap, 'INT trap missing');
    assert(termTrap > exitTrap, 'TERM trap missing');
    assert(firstUpdate > termTrap, 'auto-deploy before traps');
});

Deno.test('deploy --commit deploys the owner first',
async () => {
    const result = await deployRun(COMMIT_ARGS, COMMIT_TABLE);
    assertStrictEquals(result.status, 0, result.stderr);
    assertInOrder(result.log, [
        'git ls-remote origin refs/heads/master',
        ...DISCOVERY_CALLS,
        deployLatestCall(OWNER),
        deploysListCall(OWNER),
        deployCall(WEB),
        deploysListCall(WEB),
        ...PROBE_CALLS,
        LAST_PROBE_CALL,
    ]);
    assertEquals(linesHolding(result.log, 'jobs create'), []);
    assertEquals(linesHolding(result.log, 'services update'), []);
    assertMatch(lastLine(result.stderr), /^Revoke the API key at /);
    assertTokenHidden(result);
});

Deno.test('deploy --commit stops at a failed owner deploy',
async () => {
    const result = await deployRun(
        COMMIT_ARGS,
        answering(
            COMMIT_TABLE,
            deploysOf(OWNER, 'dep-owner', 'build_failed'),
        ),
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(result.stderr, /owner deploy dep-owner .*build_failed/);
    assertLastCall(result.log, deploysListCall(OWNER));
    assertNotMatch(result.stderr, /auto-deploy/);
    assertNotMatch(result.stderr, /may be wiped/);
});

const STANDALONE_CALLS = (flag: 'false' | 'true') => [
    CLEAN_TREE_CALL,
    ...DISCOVERY_CALLS,
    autoDeployCall(WEB, flag),
    autoDeployCall(OWNER, flag),
];

Deno.test('deploy --auto-deploy off sets both services',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'off'],
        [...discovery([WEB_ROW, OWNER_ROW]), ...AUTO_DEPLOY],
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(result.log, STANDALONE_CALLS('false'));
    assertStrictEquals(
        result.stdout,
        `${WEB} auto-deploy off\n${OWNER} auto-deploy off\n`,
    );
    assertMatch(lastLine(result.stderr), /^Revoke the API key at /);
    assertTokenHidden(result);
});

Deno.test('deploy --auto-deploy on sets both services',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'on'],
        [...discovery([WEB_ROW, OWNER_ROW]), ...AUTO_DEPLOY],
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertEquals(result.log, STANDALONE_CALLS('true'));
    assertStrictEquals(
        result.stdout,
        `${WEB} auto-deploy commit\n${OWNER} auto-deploy commit\n`,
    );
});

// The first mismatch stops the update, so nothing changed
// but that service's setting.
Deno.test('deploy --auto-deploy stops at a mismatch',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'off'],
        [
            ...discovery([WEB_ROW, OWNER_ROW]),
            ...answering(
                AUTO_DEPLOY,
                autoDeploy(WEB, 'false', { autoDeployTrigger: 'commit' }),
            ),
        ],
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(
        result.stderr,
        /srv-web autoDeployTrigger is commit, expected off/,
    );
    assertEquals(result.log, [
        CLEAN_TREE_CALL,
        ...DISCOVERY_CALLS,
        autoDeployCall(WEB, 'false'),
    ]);
});

Deno.test('deploy --auto-deploy on refuses checksPass',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'on'],
        [
            ...discovery([WEB_ROW, OWNER_ROW]),
            ...answering(
                AUTO_DEPLOY,
                autoDeploy(WEB, 'true', {
                    autoDeployTrigger: 'checksPass',
                }),
            ),
        ],
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(
        result.stderr,
        /srv-web autoDeployTrigger is checksPass, expected commit/,
    );
    assertEquals(linesHolding(result.log, OWNER), []);
});

// Only the deprecated field: yes is on, but whether it is
// On Commit is unverified, and the command says so.
Deno.test('deploy --auto-deploy on reads autoDeploy alone',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'on'],
        [
            ...discovery([WEB_ROW, OWNER_ROW]),
            autoDeploy(WEB, 'true', { autoDeploy: 'yes' }),
            autoDeploy(OWNER, 'true', { autoDeploy: 'yes' }),
        ],
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assertStrictEquals(
        result.stdout,
        `${WEB} auto-deploy yes\n${OWNER} auto-deploy yes\n`,
    );
    for (const id of [WEB, OWNER]) {
        assertMatch(
            result.stderr,
            new RegExp(`${id} auto-deploy trigger unverified`),
        );
    }
});

Deno.test('deploy --auto-deploy off refuses autoDeploy yes',
async () => {
    const result = await deployRun(
        ['--render', TOKEN, '--auto-deploy', 'off'],
        [
            ...discovery([WEB_ROW, OWNER_ROW]),
            autoDeploy(WEB, 'false', { autoDeploy: 'yes' }),
            autoDeploy(OWNER, 'false', { autoDeploy: 'no' }),
        ],
    );
    assertStrictEquals(result.status, 1, result.stderr);
    assertMatch(result.stderr, /srv-web autoDeploy is yes, expected no/);
    assertEquals(linesHolding(result.log, OWNER), []);
});

// A job wait that reaches its bound leaves the Render job
// running; the line must say so and name it. The bound here is
// zero, so the wait ends before its first poll.
Deno.test('a timed-out job wait names the job as running',
async () => {
    const result = await withFailClosedTools((tools) =>
        tools.run('sh', [
            '-c',
            'exec bash -c "$1"',
            'sh',
            'set -euo pipefail\n'
                + '. ./bin/postgres-lib\n'
                + 'TMP=$(mktemp -d)\n'
                + 'trap \'rm -rf "$TMP"\' EXIT\n'
                + 'wait_for_job crn-owner job-seed 0 seed\n',
        ]).then((run) => ({ ...run, calls: tools.calls() })));
    assertStrictEquals(result.status, 1, result.stderr);
    assertStrictEquals(
        result.stderr,
        'Error: seed job job-seed timed out (pending);'
            + ' it may still be running: wait for job-seed to'
            + ' end before a rerun\n',
    );
    assertEquals(result.calls, []);
});

// A deploy Render has not listed yet, then one still building,
// then live: each list waits the interval, and the command goes
// on once the deploy is live.
Deno.test('deploy --postgres waits for a deploy to go live',
async () => {
    const result = await deployRun(
        POSTGRES_ARGS,
        answering(POSTGRES_TABLE, {
            ...render(['deploys', 'list', OWNER], []),
            then: [
                deploysOf(OWNER, 'dep-owner', 'build_in_progress'),
                deploysOf(OWNER, 'dep-owner', 'live'),
            ],
        }),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    const ownerWait = result.log.filter((line) =>
        line === deploysListCall(OWNER) || line === SLEEP_CALL);
    assertEquals(ownerWait.slice(0, 5), [
        deploysListCall(OWNER), SLEEP_CALL,
        deploysListCall(OWNER), SLEEP_CALL,
        deploysListCall(OWNER),
    ]);
    assertInOrder(result.log, [
        deployLatestCall(OWNER),
        deploysListCall(OWNER),
        deploysListCall(OWNER),
        deploysListCall(OWNER),
        jobCreateCall(WIPE_START),
    ]);
    assert(result.stdout.includes(
        `owner deploy dep-owner of ${OWNER} live`,
    ));
});

// A deploy row may come bare, without its `deploy` wrapper.
Deno.test('deploy --commit reads a bare deploy row', async () => {
    const result = await deployRun(
        COMMIT_ARGS,
        answering(COMMIT_TABLE, render(['deploys', 'list', WEB], [
            { id: 'dep-web', status: 'live' },
        ])),
    );
    assertStrictEquals(result.status, 0, result.stderr);
    assert(result.stdout.includes(`web deploy dep-web of ${WEB} live`));
});

// A deploy wait that reaches its bound leaves the deploy
// running; the line must say so and name it. The bound here is
// zero, so the wait ends before its first list.
Deno.test('a timed-out deploy wait names the deploy as running',
async () => {
    const result = await withFailClosedTools((tools) =>
        tools.run('sh', [
            '-c',
            'exec bash -c "$1"',
            'sh',
            'set -euo pipefail\n'
                + '. ./bin/postgres-lib\n'
                + 'TMP=$(mktemp -d)\n'
                + 'trap \'rm -rf "$TMP"\' EXIT\n'
                + 'wait_for_deploy crn-owner dep-owner 0 owner\n',
        ]).then((run) => ({ ...run, calls: tools.calls() })));
    assertStrictEquals(result.status, 1, result.stderr);
    assertStrictEquals(
        result.stderr,
        'Error: owner deploy dep-owner of crn-owner timed out'
            + ' (pending); it may still be running: wait for'
            + ' dep-owner to end before a rerun\n',
    );
    assertEquals(result.calls, []);
});

// Every deploy wait has a named bound, and no deploy hands its
// wait to the CLI's unbounded --wait.
Deno.test('every deploy wait is bounded by DEPLOY_TIMEOUT_SEC',
() => {
    const lib = Deno.readTextFileSync('bin/postgres-lib')
        .replace(/\\\n\s*/g, ' ');
    assertMatch(lib, /^DEPLOY_TIMEOUT_SEC=[1-9][0-9]*$/m);
    assertMatch(lib, /wait_for_deploy [^\n]*"\$DEPLOY_TIMEOUT_SEC"/);
    for (const path of [
        'bin/postgres-lib', 'bin/deploy', 'bin/render-host-step',
        'bin/postgres-seed', 'bin/postgres-wipe',
        'bin/render-rotate-passwords',
    ]) {
        const joined = Deno.readTextFileSync(path)
            .replace(/\\\n\s*/g, ' ');
        assertNotMatch(joined, /deploys create[^\n]*--wait\b/, path);
    }
});
