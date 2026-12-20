import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    type ToolRun,
    withFailClosedTools,
} from './fixtures/fail-closed-tools.ts';
import { isIdentifier } from
    '../shared/identifier.ts';
import { existsSync } from '@std/fs';
import { join } from '@std/path';

type DeployResult = ToolRun & {
    readonly calls: readonly string[];
};

// No runDeploy case reaches ./bin/deploy past argument
// parsing (each exits on a usage error or --help), so each
// asserts that no stubbed tool was called.
function runDeploy(args: string[]): Promise<DeployResult> {
    return withFailClosedTools(async (tools) => {
        const result = await tools.run('./bin/deploy', args);
        return { ...result, calls: tools.calls() };
    });
}

Deno.test('deploy with no args exits 1 with usage',
async () => {
    const result = await runDeploy([]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --local without --postgres exits 1',
async () => {
    const result = await runDeploy(['--local', '8080']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --postgres without where exits 1',
async () => {
    const result = await runDeploy([
        '--postgres',
        'mock-data',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --local plus --commit exits 1',
async () => {
    const result = await runDeploy([
        '--local',
        '8080',
        '--commit',
        'abc',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

// Today a Render path; the harness keeps it off every host.
Deno.test('deploy --render --postgres needs --commit',
async () => {
    const result = await runDeploy([
        '--render',
        'tok',
        '--postgres',
        'mock-data',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy two seed modes exits 1',
async () => {
    const result = await runDeploy([
        '--local',
        '8080',
        '--postgres',
        'mock-data',
        '--postgres',
        'bootstrap',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertMatch(result.stderr, /exclusive/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --postgres local exits 1',
async () => {
    const result = await runDeploy([
        '--local',
        '8080',
        '--postgres',
        'local',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --postgres compose exits 1',
async () => {
    const result = await runDeploy([
        '--local',
        '8080',
        '--postgres',
        'compose',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --postgres render exits 1',
async () => {
    const result = await runDeploy([
        '--local',
        '8080',
        '--postgres',
        'render',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy unknown flag exits 1 with usage',
async () => {
    const result = await runDeploy(['--bogus']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy --help exits 0', async () => {
    const result = await runDeploy(['--help']);
    assertStrictEquals(result.status, 0);
    assertMatch(result.stdout, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

Deno.test('deploy -h exits 0', async () => {
    const result = await runDeploy(['-h']);
    assertStrictEquals(result.status, 0);
    assertMatch(result.stdout, /Usage: \.\/bin\/deploy/);
    assertEquals(result.calls, []);
});

const RENDER_USAGE = [
    '       ./bin/deploy --render TOKEN --commit SHA\n',
    '       ./bin/deploy --render TOKEN --commit SHA\n'
        + '                    --postgres mock-data|bootstrap\n',
    '       ./bin/deploy --render TOKEN --auto-deploy off|on\n',
];

Deno.test('deploy usage pairs --commit with --postgres',
async () => {
    const result = await runDeploy(['--help']);
    assertStrictEquals(result.status, 0);
    for (const line of RENDER_USAGE) {
        assert(result.stdout.includes(line), line);
    }
    assertEquals(result.calls, []);
});

// Each is refused by the --auto-deploy rule itself, by its
// own message, never as an unknown argument.
const AUTO_DEPLOY_REFUSALS: readonly {
    readonly args: readonly string[];
    readonly error: string;
}[] = [
    {
        args: ['--render', 'tok', '--auto-deploy', 'off',
            '--commit', 'abc'],
        error: 'Error: --auto-deploy takes only --render\n',
    },
    {
        args: ['--render', 'tok', '--auto-deploy', 'on',
            '--postgres', 'mock-data'],
        error: 'Error: --auto-deploy takes only --render\n',
    },
    {
        args: ['--render', 'tok', '--auto-deploy'],
        error: 'Error: --auto-deploy requires off or on\n',
    },
    {
        args: ['--render', 'tok', '--auto-deploy', 'maybe'],
        error: 'Error: --auto-deploy must be off or on\n',
    },
    {
        args: ['--local', '8080', '--auto-deploy', 'off'],
        error: 'Error: --auto-deploy takes only --render\n',
    },
];

for (const { args, error } of AUTO_DEPLOY_REFUSALS) {
    Deno.test(`deploy ${args.join(' ')} exits 1`, async () => {
        const result = await runDeploy([...args]);
        assertStrictEquals(result.status, 1);
        assert(result.stderr.startsWith(error), result.stderr);
        assertMatch(result.stderr, /Usage: \.\/bin\/deploy/);
        assertNotMatch(result.stderr, /unknown argument/);
        assertEquals(result.calls, []);
    });
}

Deno.test('deploy source owns the local stack', () => {
    const src = Deno.readTextFileSync('bin/deploy');
    assertMatch(src, /\.\/bin\/test validate/);
    assertMatch(src, /\.\/bin\/test postgres/);
    assertMatch(src, /\.\/bin\/test browser/);
    assertMatch(
        src,
        /docker compose up -d --wait postgres/,
    );
    assertMatch(src, /docker compose --profile '\*' build/);
    assertMatch(
        src,
        /bin\/postgres-wipe --postgres local/,
    );
    assertMatch(
        src,
        /bin\/postgres-seed --postgres local/,
    );
    assertMatch(
        src,
        /docker compose up -d --wait server/,
    );
    assertNotMatch(src, /bin\/serve/);
    assertNotMatch(src, /bin\/build --no-zip/);
    assertNotMatch(src, /HTTP_SERVER_PORT/);
    assertNotMatch(
        src,
        /echo \$FA_POSTGRES_\w*(URL|PASSWORD)/,
    );
    assertNotMatch(src, /echo \$FA_JWT_HMAC_SIGNING_KEY/);
    assertMatch(src, /\. "\$BIN\/compose-lib"/);
    assertMatch(src, /mint_compose_env "\$LOCAL_PORT"/);
    assertNotMatch(src, /openssl rand/);
    const order = [
        'docker compose up -d --wait postgres',
        "docker compose --profile '*' build",
        './bin/postgres-wipe --postgres local',
        './bin/postgres-seed --postgres local "$MODE"',
        'compose_api_login',
        'docker compose up -d --wait server',
        'echo "Outbox: $FA_MAIL_OUTBOX_DIRECTORY"',
    ].map((step) => src.indexOf(step));
    for (const [at, step] of order.entries()) {
        assert(step >= 0, `step ${at} missing`);
        assert(at === 0 || (order[at - 1] ?? 0) < step,
            `step ${at} out of order`);
    }
    assertNotMatch(src, /docker compose run --rm migrate/);
    const trapAt = src.indexOf('trap ');
    const upAt = src.indexOf(
        'docker compose up -d --wait postgres',
    );
    assert(trapAt >= 0, 'trap missing');
    assert(upAt >= 0, 'compose up missing');
    assert(trapAt < upAt, 'trap after Docker');
});

// The local path past its gates: the tree's scripts copied
// to a root whose ./bin/test passes, its tree answered
// clean at the door, every docker call answered 0, and the
// park's sleep failing, so the run ends there.
// Each image a later call runs is built first: a build
// that skips a profiled service leaves `run` an image from
// an older tree, which may carry no FA_GIT_SHA proof at all.
const LOCAL_TREE = [
    'bin/deploy',
    'compose.yaml',
    'bin/build-lib',
    'bin/clean-tree-lib',
    'bin/deno-version-lib',
    'Dockerfile',
    'bin/compose-lib',
    'bin/postgres-lib',
    'bin/postgres-seed',
    'bin/postgres-wipe',
];
const PARK_ENDED = 9;
const STUB_SHA = 'a'.repeat(40);

Deno.test('deploy --local builds every image it runs',
async () => {
    await withFailClosedTools(async (tools) => {
        const tree = join(tools.home, 'tree');
        Deno.mkdirSync(join(tree, 'bin'), { recursive: true });
        for (const path of LOCAL_TREE) {
            Deno.copyFileSync(path, join(tree, path));
        }
        Deno.writeTextFileSync(
            join(tree, 'bin', 'test'),
            '#!/bin/bash\nexit 0\n',
            { mode: 0o755 },
        );
        tools.answer([
            { tool: 'git',
                argv: ['status', '--porcelain',
                    '--untracked-files=normal'],
                status: 0, stdout: '' },
            { tool: 'git', argv: ['-C', '.', 'log'],
                status: 0, stdout: `${STUB_SHA} 0 Stub\n` },
            { tool: 'git', argv: ['rev-parse', 'HEAD'],
                status: 0, stdout: `${STUB_SHA}\n` },
            { tool: 'docker', argv: ['compose'],
                status: 0, stdout: '' },
            { tool: 'sleep', argv: ['3600'],
                status: PARK_ENDED, stdout: '' },
        ]);
        // ./bin/test's --allow-run names ./bin/deploy, never a
        // copy of it, and names sh: sh execs the copy.
        const result = await tools.run('sh', [
            '-c', 'exec "$0" "$@"', join(tree, 'bin', 'deploy'),
            '--local', '8080', '--postgres', 'mock-data',
        ]);
        assertStrictEquals(result.status, PARK_ENDED,
            result.stderr);
        const file = `-f ${tree}/compose.yaml`;
        assertEquals(
            tools.calls().filter((call) =>
                call.startsWith('docker ')),
            [
                'docker compose up -d --wait postgres',
                'docker compose --profile * build',
                `docker compose ${file} run --build --rm wipe`,
                `docker compose ${file} run --build --rm seed`
                    + ' --mock-data',
                'docker compose exec -T'
                    + ' -e FA_POSTGRES_API_PASSWORD postgres'
                    + ' psql -v ON_ERROR_STOP=1'
                    + ' -U fa_owner_compose -d fa_ledger',
                'docker compose up -d --wait server',
                'docker compose down --remove-orphans',
            ],
        );
        // The served stack mails to the outbox compose-lib
        // minted, its path printed once the server is up,
        // and the teardown takes it with the stack.
        const printed = /^Outbox: (\/\S+)$/m.exec(result.stdout);
        assert(printed !== null, result.stdout);
        assertMatch(printed[1]!, /\/fusion-outbox\.[^/]+$/);
        assertStrictEquals(existsSync(printed[1]!), false);
    });
});

Deno.test('deploy INT TERM traps exit the park', () => {
    const src = Deno.readTextFileSync('bin/deploy');
    assertMatch(src, /trap 'compose_down_once; exit 130' INT/);
    assertMatch(src, /trap 'compose_down_once; exit 143' TERM/);
    const intAt = src.indexOf(
        "trap 'compose_down_once; exit 130' INT",
    );
    const termAt = src.indexOf(
        "trap 'compose_down_once; exit 143' TERM",
    );
    const parkAt = src.indexOf('while true; do');
    assert(intAt >= 0, 'INT trap missing');
    assert(termAt >= 0, 'TERM trap missing');
    assert(parkAt >= 0, 'park loop missing');
    assert(intAt < parkAt, 'INT trap after park');
    assert(termAt < parkAt, 'TERM trap after park');
});

Deno.test('deploy source render path is the CLI',
() => {
    const src = Deno.readTextFileSync('bin/deploy');
    const lib = Deno.readTextFileSync(
        'bin/postgres-lib',
    );
    const combined = `${src}\n${lib}`;
    assertMatch(
        src,
        /git ls-remote origin refs\/heads\/master/,
    );
    assertMatch(combined, /render deploys create/);
    assertMatch(combined, /--commit "\$sha" --confirm -o json/);
    assertMatch(combined, /render deploys list "\$service_id"/);
    assertNotMatch(src, /--clear-cache/);
    assertMatch(combined, /type -P render/);
    assertNotMatch(combined, /http_json/);
});

Deno.test('deploy oracle curls bound their wait',
() => {
    const src = Deno.readTextFileSync('bin/deploy');
    assertMatch(src, /ORACLE_TIMEOUT_SEC=/);
    assertMatch(
        src,
        /--max-time "\$ORACLE_TIMEOUT_SEC"/,
    );
    const curls = [...src.matchAll(/\$\(curl /g)];
    const bounds = [...src.matchAll(
        /--max-time "\$ORACLE_TIMEOUT_SEC"/g,
    )];
    assert(curls.length > 0, 'curl missing');
    assertStrictEquals(curls.length, bounds.length);
});

Deno.test('deploy organizations oracle carries'
    + ' Operation-ID', () => {
    const src = Deno.readTextFileSync('bin/deploy');
    const assigned = src.match(
        /^PROBE_OPERATION_ID=([A-Za-z0-9_-]+)$/m,
    );
    assert(
        assigned !== null,
        'PROBE_OPERATION_ID missing',
    );
    const id = assigned?.[1];
    assert(id !== undefined);
    assert(isIdentifier(id));
    assertMatch(
        src,
        /-H "Operation-ID: \$\{PROBE_OPERATION_ID\}"/,
    );
    assertMatch(src, /want=401/);
});
