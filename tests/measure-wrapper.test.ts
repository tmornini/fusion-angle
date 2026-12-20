import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import { existsSync } from '@std/fs';
import { join } from '@std/path';
import { PINNED_DENO_ANSWER } from './fixtures/script-replica.ts';

// bin/measure runs with deno and docker stubbed on PATH.
// Each stub appends one tab-separated line to a log: deno
// the environment the wrapper handed it, docker its
// compose project and arguments. The deno says it is the
// pinned version, so the wrapper's first call, the
// version door's, lets it on. Every ambient value is
// a decoy the wrapper must not pass through to a local
// sweep. The result cache's root and the timer's ledger
// are /dev/null by the rule
// tests/sha-result-cache-isolation.test.ts pins for every
// script a test spawns in this checkout.
const AMBIENT = 'ambient';

type WrapperRun = {
    readonly code: number;
    readonly calls: readonly (readonly string[])[];
};

async function runMeasureWrapper(
    args: readonly string[],
    denoExit: number,
): Promise<WrapperRun> {
    const dir = Deno.makeTempDirSync({
        prefix: 'fa-measure-wrapper-',
    });
    const log = join(dir, 'calls.log');
    try {
        Deno.writeTextFileSync(
            join(dir, 'deno'),
            '#!/bin/bash\n'
            + 'printf \'deno\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s'
            + '\\t%s\\t%s\\t%s\\n\'\\\n'
            + '    "${FA_POSTGRES_OWNER_URL-}" \\\n'
            + '    "${FA_POSTGRES_OWNER_PASSWORD-}" \\\n'
            + '    "${FA_JWT_HMAC_SIGNING_KEY-}" "${FA_PORT-}" \\\n'
            + '    "${COMPOSE_PROJECT_NAME-}" \\\n'
            + '    "${FA_POSTGRES_API_URL-}" "$*" \\\n'
            + '    "${FA_MAIL_FROM-}" "${FA_PUBLIC_ORIGIN-}" \\\n'
            + '    "${FA_MAIL_OUTBOX_DIRECTORY-}" \\\n'
            + `    >> "${log}"\n`
            + PINNED_DENO_ANSWER
            + 'case "$*" in\n'
            + `    *measure.ts*) exit ${denoExit} ;;\n`
            + 'esac\n'
            + 'exit 0\n',
            { mode: 0o755 },
        );
        Deno.writeTextFileSync(
            join(dir, 'docker'),
            '#!/bin/bash\n'
            + 'printf \'docker\\t%s\\t%s\\n\' \\\n'
            + '    "${COMPOSE_PROJECT_NAME-}" "$*" \\\n'
            + `    >> "${log}"\n`,
            { mode: 0o755 },
        );
        const output = await new Deno.Command('./bin/measure', {
            args: [...args],
            signal: AbortSignal.timeout(10_000),
            env: {
                PATH: `${dir}:${Deno.env.get('PATH') ?? ''}`,
                FA_POSTGRES_OWNER_URL: AMBIENT,
                FA_POSTGRES_API_URL: AMBIENT,
                FA_POSTGRES_OWNER_PASSWORD: AMBIENT,
                FA_JWT_HMAC_SIGNING_KEY: AMBIENT,
                FA_PORT: AMBIENT,
                COMPOSE_PROJECT_NAME: AMBIENT,
                FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
                FA_TOOL_DURATIONS_PATH: '/dev/null',
            },
            stdout: 'null',
            stderr: 'null',
        }).output();
        const text = Deno.readTextFileSync(log);
        return {
            code: output.code,
            calls: text.trimEnd().split('\n')
                .map((line) => line.split('\t')),
        };
    } finally {
        Deno.removeSync(dir, { recursive: true });
    }
}

// The door's question, asked before anything is minted:
// deno sees the ambient environment and nothing else.
const VERSION_CALL = [
    'deno', AMBIENT, AMBIENT, AMBIENT, AMBIENT, AMBIENT, AMBIENT,
    '--version',
];

Deno.test('a local sweep mints its own compose stack',
async () => {
    const run = await runMeasureWrapper(['--runs', '1'], 0);
    assertStrictEquals(run.code, 0);
    assertStrictEquals(run.calls.length, 4);
    const [version, up, sweep, down] = run.calls;
    assertEquals(version!.slice(0, 8), VERSION_CALL);
    const [, project, upArgs] = up!;
    assertMatch(project!, /^fa-measure-[0-9]+$/);
    assertStrictEquals(upArgs, 'compose up -d --wait postgres');
    const [, ownerUrl, , key, port, , apiUrl, sweepArgs] = sweep!;
    assertMatch(sweepArgs!, /measure\.ts --runs 1$/);
    assertMatch(
        sweepArgs!,
        new RegExp('--allow-env=FA_CHROME,FA_JWT_HMAC_SIGNING_KEY,'
            + 'FA_POSTGRES_API_URL,FA_MAIL_FROM '),
    );
    // Compose interpolates the server's mail names for the
    // seed the sweep runs, so the stack mints them, and its
    // teardown takes the outbox it made.
    const [mailFrom, origin, outbox] = sweep!.slice(8);
    assertStrictEquals(mailFrom, 'walk@localhost');
    assertStrictEquals(origin, 'http://localhost:8080');
    assertMatch(outbox!, /^\/\S+\/fusion-outbox\.[^/]+$/);
    assertStrictEquals(existsSync(outbox!), false);
    assertMatch(
        ownerUrl!,
        /^postgres:\/\/fa_owner_compose:[0-9a-f]{32}@127\.0\.0\.1:5432\//,
    );
    assertMatch(
        apiUrl!,
        /^postgres:\/\/fa_api_compose:[0-9a-f]{32}@127\.0\.0\.1:5432\//,
    );
    assertMatch(key!, /^[0-9a-f]{64}$/);
    assertStrictEquals(port, '8080');
    assertEquals(
        down,
        ['docker', project!, 'compose down --remove-orphans'],
    );
});

Deno.test('a failed sweep still takes its stack down',
async () => {
    const run = await runMeasureWrapper(['--runs', '1'], 3);
    assertStrictEquals(run.code, 3);
    assertStrictEquals(run.calls.length, 4);
    assertEquals(run.calls[0]!.slice(0, 8), VERSION_CALL);
    assertStrictEquals(run.calls[3]![0], 'docker');
    assertStrictEquals(
        run.calls[3]![2],
        'compose down --remove-orphans',
    );
});

Deno.test('a run without a local sweep leaves compose be',
async () => {
    for (const args of [
        ['--help'],
        ['--visualize'],
        ['--base-url', 'http://127.0.0.1:1', '--password', 'p'],
    ]) {
        const run = await runMeasureWrapper(args, 0);
        assertStrictEquals(run.code, 0);
        assertStrictEquals(run.calls.length, 2, args.join(' '));
        assertEquals(
            run.calls[0]!.slice(0, 8), VERSION_CALL, args.join(' '),
        );
        assertEquals(
            run.calls[1]!.slice(0, 7),
            ['deno', AMBIENT, AMBIENT, AMBIENT, AMBIENT,
                AMBIENT, AMBIENT],
            args.join(' '),
        );
    }
});

// measure.ts seeds, then logs the api in, itself; the
// wrapper only brings the database up.
Deno.test('the wrapper leaves seed and api login to measure.ts',
() => {
    const src = Deno.readTextFileSync('bin/measure');
    assert(
        src.indexOf('up -d --wait postgres')
            < src.indexOf('web-app/app/measure.ts'),
    );
    assertNotMatch(src, /postgres-migrate\.ts/);
    assertNotMatch(src, /compose_api_login/);
});

// measure.ts spawns the server itself, past the stubbed deno,
// so its limits are read from the source's one constant.
Deno.test('the measure server is handed the ruled limits', () => {
    const source = Deno.readTextFileSync(
        'web-app/app/measure.ts',
    );
    const block = source.match(
        /const NOTIFICATION_LIMITS = \{([^}]*)\}/,
    );
    assert(block !== null);
    assertMatch(block[1]!, /perIdentity: '16',/);
    assertMatch(block[1]!, /perProcess: '1024',/);
    assertMatch(block[1]!, /heartbeatSeconds: '20',/);
});
