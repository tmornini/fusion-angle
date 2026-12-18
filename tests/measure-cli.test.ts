import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    DEFAULT_RUNS,
    MEASURE_API_LOGIN_COMMAND,
    MEASURE_DEMO_EMAIL,
    MEASURE_SEED_COMMAND,
    MEASURE_SERVER_ENTRY,
    apiLoginFailure,
    finalizeMeasureCli,
    isVisualizeOnly,
    lastJsonLogMessage,
    measureApiLoginArgs,
    measureSeedArgs,
    measureServerArgs,
    measureServerEnv,
    needsLocalMeasureServer,
    parseMeasureArgv,
    passwordFromSeedReveal,
    readMeasureServeEnv,
    type MeasureCliFlags,
} from '../web-app/app/measure-cli.ts';
import { seedAddress } from
    '../api/mock-data/seed-address.ts';

function baseFlags(
    over: Partial<MeasureCliFlags> = {},
): MeasureCliFlags {
    return {
        check: false,
        record: false,
        writeBudgets: false,
        visualize: false,
        profile: false,
        pages: null,
        runs: DEFAULT_RUNS,
        runsExplicit: false,
        baseUrl: null,
        password: null,
        ...over,
    };
}

Deno.test('DEFAULT_RUNS is 25', () => {
    assertStrictEquals(DEFAULT_RUNS, 25);
});

Deno.test('bare argv applies full ceremony', () => {
    const result = finalizeMeasureCli(baseFlags());
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(result.cli.record, true);
    assertStrictEquals(result.cli.writeBudgets, true);
    assertStrictEquals(result.cli.visualize, true);
    assertStrictEquals(result.cli.runs, 25);
    assertStrictEquals(result.cli.check, false);
    assertStrictEquals(result.cli.profile, false);
    assertStrictEquals(result.cli.pages, null);
    assertStrictEquals(result.cli.runsExplicit, false);
});

Deno.test('record with --pages is illegal', () => {
    const result = finalizeMeasureCli(
        baseFlags({
            record: true,
            pages: ['workbox'],
        }),
    );
    assertStrictEquals(result.kind, 'error');
    if (result.kind !== 'error') return;
    assertMatch(result.message, /--record/);
    assertMatch(result.message, /omit --pages/);
});

Deno.test('write-budgets with --pages is illegal', () => {
    const result = finalizeMeasureCli(
        baseFlags({
            writeBudgets: true,
            pages: ['workbox'],
        }),
    );
    assertStrictEquals(result.kind, 'error');
    if (result.kind !== 'error') return;
    assertMatch(result.message, /--write-budgets/);
    assertMatch(result.message, /omit --pages/);
});

Deno.test('explicit --runs alone is not bare', () => {
    const result = finalizeMeasureCli(
        baseFlags({
            runs: 5,
            runsExplicit: true,
        }),
    );
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(result.cli.record, false);
    assertStrictEquals(result.cli.writeBudgets, false);
    assertStrictEquals(result.cli.visualize, false);
    assertStrictEquals(result.cli.runs, 5);
    assertStrictEquals(result.cli.runsExplicit, true);
});

Deno.test('visualize alone is not bare', () => {
    const result = finalizeMeasureCli(
        baseFlags({ visualize: true }),
    );
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(result.cli.visualize, true);
    assertStrictEquals(result.cli.record, false);
    assertStrictEquals(result.cli.writeBudgets, false);
});

Deno.test('profile is not bare', () => {
    const result = finalizeMeasureCli(
        baseFlags({ profile: true }),
    );
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(result.cli.profile, true);
    assertStrictEquals(result.cli.record, false);
    assertStrictEquals(result.cli.writeBudgets, false);
    assertStrictEquals(result.cli.visualize, false);
});

Deno.test('record full registry leaves flags', () => {
    const input = baseFlags({
        record: true,
        pages: null,
        runs: 30,
        runsExplicit: true,
    });
    const result = finalizeMeasureCli(input);
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertEquals(result.cli, input);
});

Deno.test('parse accepts --base-url and --password', () => {
    const result = parseMeasureArgv([
        '--base-url',
        'http://127.0.0.1:8080/',
        '--password',
        'secret',
    ]);
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(
        result.cli.baseUrl,
        'http://127.0.0.1:8080',
    );
    assertStrictEquals(result.cli.password, 'secret');
    assertStrictEquals(result.cli.record, false);
    assertStrictEquals(result.cli.writeBudgets, false);
});

Deno.test('unknown flags still error', () => {
    const result = parseMeasureArgv(['--not-a-flag']);
    assertStrictEquals(result.kind, 'error');
    if (result.kind !== 'error') return;
    assertStrictEquals(
        result.message,
        'Unknown flag: --not-a-flag',
    );
});

Deno.test('--base-url requires a password', () => {
    const result = parseMeasureArgv(
        ['--base-url', 'http://127.0.0.1:8080'],
        {},
    );
    assertStrictEquals(result.kind, 'error');
    if (result.kind !== 'error') return;
    assertMatch(result.message, /--password/);
    assertMatch(result.message, /FA_MEASURE_PASSWORD/);
});

Deno.test('FA_MEASURE_PASSWORD satisfies --base-url', () => {
    const result = parseMeasureArgv(
        ['--base-url', 'http://127.0.0.1:8080'],
        { FA_MEASURE_PASSWORD: 'from-env' },
    );
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(result.cli.password, 'from-env');
});

Deno.test('visualize-only is disk-only, no local server', () => {
    const cli = baseFlags({ visualize: true });
    assertStrictEquals(isVisualizeOnly(cli), true);
    assertStrictEquals(needsLocalMeasureServer(cli), false);
});

Deno.test('measure --help runs without env permission',
async () => {
    const output = await new Deno.Command('deno', {
        args: [
            'run',
            '--frozen',
            '--allow-read',
            'web-app/app/measure.ts',
            '--help',
        ],
        signal: AbortSignal.timeout(15_000),
        env: {
            FA_POSTGRES_API_URL: '',
            FA_JWT_HMAC_SIGNING_KEY: '',
            FA_MEASURE_PASSWORD: '',
            FA_CHROME: '',
        },
    }).output();
    const stdout = new TextDecoder().decode(
        output.stdout,
    );
    const stderr = new TextDecoder().decode(
        output.stderr,
    );
    assertStrictEquals(
        output.code,
        0,
        stderr.trim() || stdout.trim(),
    );
    assertMatch(stdout, /Usage: \.\/measure/);
    assertNotMatch(stderr, /Requires env access/);
});

Deno.test(
    'measure wrapper grants env only when needed',
() => {
    const src = Deno.readTextFileSync('bin/measure');
    assertMatch(
        src,
        /--allow-env=FA_CHROME,FA_MEASURE_PASSWORD/,
    );
    assertMatch(
        src,
        /sweep_env=FA_CHROME,FA_JWT_HMAC_SIGNING_KEY,FA_POSTGRES_API_URL/,
    );
    assertMatch(src, /\n    sweep_env="\$sweep_env,FA_MAIL_FROM"\n/);
    assertNotMatch(
        src,
        /(FA_)?MEASURE_PASSWORD,FA_POSTGRES_API_URL/,
    );
});

Deno.test('bare ceremony needs a local Node server', () => {
    const result = finalizeMeasureCli(baseFlags());
    assertStrictEquals(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assertStrictEquals(isVisualizeOnly(result.cli), false);
    assertStrictEquals(
        needsLocalMeasureServer(result.cli),
        true,
    );
});

Deno.test('--base-url skips the local Node spawn', () => {
    const cli = baseFlags({
        baseUrl: 'http://127.0.0.1:8080',
        password: 'secret',
    });
    assertStrictEquals(needsLocalMeasureServer(cli), false);
});

Deno.test('local serve requires Postgres, HMAC, and sender env',
() => {
    const missingUrl = readMeasureServeEnv({
        FA_JWT_HMAC_SIGNING_KEY: 'k',
    });
    assertStrictEquals(missingUrl.kind, 'error');
    if (missingUrl.kind !== 'error') return;
    assertMatch(missingUrl.message, /FA_POSTGRES_API_URL/);

    const missingKey = readMeasureServeEnv({
        FA_POSTGRES_API_URL: 'postgres://x',
        FA_MAIL_FROM: 'walk@localhost',
    });
    assertStrictEquals(missingKey.kind, 'error');
    if (missingKey.kind !== 'error') return;
    assertMatch(
        missingKey.message,
        /FA_JWT_HMAC_SIGNING_KEY/,
    );

    const empty = readMeasureServeEnv({
        FA_POSTGRES_API_URL: '',
        FA_JWT_HMAC_SIGNING_KEY: 'k',
    });
    assertStrictEquals(empty.kind, 'error');

    // The sender is the wrapper's minted one, required as
    // the logins are: the server refuses to boot without it.
    for (const from of [undefined, '']) {
        const missingFrom = readMeasureServeEnv({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_MAIL_FROM: from,
        });
        assertStrictEquals(missingFrom.kind, 'error');
        if (missingFrom.kind !== 'error') return;
        assertMatch(missingFrom.message, /FA_MAIL_FROM/);
    }

    const ok = readMeasureServeEnv({
        FA_POSTGRES_API_URL: 'postgres://x',
        FA_JWT_HMAC_SIGNING_KEY: 'k',
        FA_MAIL_FROM: 'walk@localhost',
    });
    assertStrictEquals(ok.kind, 'ok');
    if (ok.kind !== 'ok') return;
    assertStrictEquals(ok.env.postgresUrl, 'postgres://x');
    assertStrictEquals(ok.env.jwtHmacSigningKey, 'k');
    assertStrictEquals(ok.env.mailFrom, 'walk@localhost');
});

// The measured server is the compiled binary, launched from
// its build directory, so its one writable outbox is
// fa-outbox there, named by the directory's canonical path;
// its links name the origin it serves. The key is never
// set: an outbox refuses one.
Deno.test('the measured server mails to fa-outbox where it runs',
() => {
    assertEquals(
        measureServerEnv(
            {
                postgresUrl: 'postgres://x',
                jwtHmacSigningKey: 'k',
                mailFrom: 'walk@localhost',
            },
            '/private/var/build',
            4321,
        ),
        {
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_PORT: '4321',
            FA_MAIL_TRANSPORT: 'outbox:/private/var/build/fa-outbox',
            FA_MAIL_FROM: 'walk@localhost',
            FA_PUBLIC_ORIGIN: 'http://127.0.0.1:4321',
        },
    );
});

Deno.test('passwordFromSeedReveal reads tab lines', () => {
    const text = [
        'Save your demo sign-ins — shown once;',
        '',
        seedAddress('sarah.chen') + '\talice-secret',
        MEASURE_DEMO_EMAIL + '\tdemo-secret',
    ].join('\n');
    assertStrictEquals(
        passwordFromSeedReveal(
            text,
            MEASURE_DEMO_EMAIL,
        ),
        'demo-secret',
    );
});

Deno.test('passwordFromSeedReveal misses empty secret', () => {
    assertStrictEquals(
        passwordFromSeedReveal(
            MEASURE_DEMO_EMAIL + '\t',
            MEASURE_DEMO_EMAIL,
        ),
        null,
    );
    assertStrictEquals(
        passwordFromSeedReveal(
            'other@example.com\tx',
            MEASURE_DEMO_EMAIL,
        ),
        null,
    );
});

Deno.test('lastJsonLogMessage takes the last message', () => {
    const text = [
        'not json',
        '{"level":"info","message":"listening"}',
        '{"level":"error","message":'
            + '"database is not empty; refuse to seed"}',
    ].join('\n');
    assertStrictEquals(
        lastJsonLogMessage(text),
        'database is not empty; refuse to seed',
    );
    assertStrictEquals(lastJsonLogMessage('plain'), null);
});

Deno.test('local spawn is seed then ./fusion-angle serve', () => {
    assertStrictEquals(MEASURE_SEED_COMMAND, './bin/postgres-seed');
    assertEquals(measureSeedArgs(), [
        '--postgres', 'local', '--mock-data',
    ]);
    assertStrictEquals(MEASURE_SERVER_ENTRY, './fusion-angle');
    assertEquals(measureServerArgs(), ['serve']);
});

Deno.test('the api login child runs compose_api_login', () => {
    assertStrictEquals(MEASURE_API_LOGIN_COMMAND, 'bash');
    assertEquals(measureApiLoginArgs(), [
        '-c', '. ./bin/compose-lib && compose_api_login',
    ]);
});

Deno.test('a failed api login names psql\'s reason', async () => {
    const ended = await new Deno.Command('sh', {
        args: [
            '-c',
            'echo \'psql: ERROR: role "fa_api" does not exist\' >&2;'
                + ' exit 1',
        ],
        // This file names bin/measure, so the shell is
        // handed /dev/null for the result cache's root
        // and for the timer's ledger
        // (tests/sha-result-cache-isolation.test.ts).
        env: {
            FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
            FA_TOOL_DURATIONS_PATH: '/dev/null',
        },
        stdout: 'null',
        stderr: 'piped',
    }).output();
    assertStrictEquals(
        apiLoginFailure({
            code: ended.code,
            signal: ended.signal,
            stderr: new TextDecoder().decode(ended.stderr),
        }),
        'api login failed: exit 1: psql: ERROR: role "fa_api"'
            + ' does not exist',
    );
    assertStrictEquals(
        apiLoginFailure({ code: 143, signal: 'SIGTERM', stderr: '' }),
        'api login failed: signal SIGTERM',
    );
});

Deno.test('measure seeds, logs the api in, then serves', () => {
    const src = Deno.readTextFileSync('web-app/app/measure.ts');
    const commandAt = (command: string): number =>
        src.search(new RegExp('new Deno\\.Command\\(\\s*' + command));
    const seedAt = commandAt('MEASURE_SEED_COMMAND');
    const loginAt = commandAt('MEASURE_API_LOGIN_COMMAND');
    const serveAt = commandAt('MEASURE_SERVER_ENTRY');
    assert(seedAt !== -1, 'no seed child');
    assert(loginAt > seedAt, 'no api login child after the seed');
    assert(serveAt > loginAt, 'the server starts before the login');
});

Deno.test('measure discovery has no identity sentinel', () => {
    const src = Deno.readTextFileSync(
        'web-app/app/measure.ts',
    );
    assertNotMatch(src, /identityId=current/);
    assertNotMatch(src, /Tony Stark/);
    assertMatch(src, /Detail URL discovery failed/);
});
