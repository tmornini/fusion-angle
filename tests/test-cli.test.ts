import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { existsSync } from '@std/fs';
import { dirname, join } from '@std/path';
import {
    commitAll,
    copyFromCheckout,
    copyWorkingTree,
    GATE_LIBRARIES,
    PINNED_DENO_ANSWER,
    runInReplica,
    searchPath,
    withRepository,
} from './fixtures/script-replica.ts';

// Where the test command lives in this checkout.
const TEST = 'bin/test';

// The source of one shell function, header to closing
// brace.
function functionBody(src: string, name: string): string {
    const at = src.indexOf(`\n${name}() {\n`);
    assert(at >= 0, `${name} missing`);
    const end = src.indexOf('\n}\n', at);
    assert(end > at, `${name} unclosed`);
    return src.slice(at, end);
}

// No case run through here gets past the arguments: each
// stops at a usage error, which the script answers before
// it reads the tree (tests/clean-tree-cli.test.ts), so
// this checkout's tree is never asked about. GIT_DIR is
// /dev/null, which is no repository, to make that so: a
// case that got past the arguments would be refused on
// any tree, clean or not. The result cache is handed
// /dev/null for its root all the same, and the timer
// /dev/null for its ledger. tests/sha-result-cache-
// isolation.test.ts pins all three.
async function runTest(
    args: string[],
    env: Record<string, string> = {},
): Promise<{
    readonly status: number;
    readonly stdout: string;
    readonly stderr: string;
}> {
    const output = await new Deno.Command('./bin/test', {
        args,
        signal: AbortSignal.timeout(4000),
        env: {
            FA_POSTGRES_ROOT_URL: '',
            FA_POSTGRES_OWNER_URL: '',
            FA_POSTGRES_API_URL: '',
            FA_JWT_HMAC_SIGNING_KEY: '',
            GIT_DIR: '/dev/null',
            FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
            FA_TOOL_DURATIONS_PATH: '/dev/null',
            ...env,
        },
    }).output();
    const decoder = new TextDecoder();
    return {
        status: output.code,
        stdout: decoder.decode(output.stdout),
        stderr: decoder.decode(output.stderr),
    };
}

type DenoCalls = {
    readonly status: number;
    readonly stderr: string;
    readonly calls: readonly string[];
};

// The test command runs with deno stubbed on PATH, in a
// repository of its own: the script refuses a dirty tree,
// and this checkout's tree is not a test's to keep clean
// (tests/fixtures/script-replica.ts). The replica holds
// the script and what it sources, or the whole working
// tree for the one case that lints it. The stub appends
// one line per call: the worker count, whether the call
// runs files in parallel (deno reads DENO_JOBS only then),
// the time zone, and the subcommand, "unset" for what the
// call was not handed. It says it is the pinned version,
// so the version door's call is the first line and lets
// the script on. The environment is cleared, so a
// worker count this suite itself runs under is no decoy.
//
// The result cache is handed /dev/null for its root, where
// no root can be made, and the timer /dev/null for its
// ledger, which means there is none: either would ask the
// stub for more than the script's own calls.
async function denoCalls(
    args: readonly string[],
    env: Record<string, string>,
    holds: 'the script' | 'the working tree',
): Promise<DenoCalls> {
    const results: DenoCalls[] = [];
    await withRepository(async (repository) => {
        const stubs = join(repository.dir, 'stubs');
        const log = join(repository.dir, 'calls.log');
        await Deno.mkdir(stubs);
        Deno.writeTextFileSync(
            join(stubs, 'deno'),
            '#!/bin/bash\n'
            + 'parallel=serial\n'
            + 'for arg in "$@"; do\n'
            + '    if [ "$arg" = --parallel ]; then\n'
            + '        parallel=parallel\n'
            + '    fi\n'
            + 'done\n'
            + 'printf \'%s %s %s %s\\n\' "${DENO_JOBS-unset}" \\\n'
            + '    "$parallel" "${TZ-unset}" "$1" \\\n'
            + `    >> "${log}"\n`
            + PINNED_DENO_ANSWER,
            { mode: 0o755 },
        );
        Deno.writeTextFileSync(log, '');
        if (holds === 'the working tree') {
            await copyWorkingTree(repository.repo);
        } else {
            copyFromCheckout(
                repository.repo, [TEST, ...GATE_LIBRARIES],
            );
        }
        await commitAll(repository.repo, 'The test script');
        const run = await runInReplica(
            repository, `./${TEST}`, args,
            { PATH: `${stubs}:${searchPath()}`, ...env },
        );
        const calls = Deno.readTextFileSync(log);
        results.push({
            status: run.status,
            stderr: run.stderr,
            calls: calls === '' ? [] : calls.trimEnd().split('\n'),
        });
    });
    return results[0]!;
}

// The operator's machine is usually running other work, so
// the suite takes four workers unless one run asks.
Deno.test('test memory runs each pass on four workers',
async () => {
    const run = await denoCalls(['memory'], {}, 'the script');
    assertStrictEquals(run.status, 0);
    assertEquals(run.calls, [
        'unset serial unset --version',
        '4 parallel UTC test',
        '4 parallel Pacific/Honolulu test',
    ]);
});

Deno.test('test memory keeps a worker count it is given',
async () => {
    const run = await denoCalls(
        ['memory'], { DENO_JOBS: '16' }, 'the script',
    );
    assertStrictEquals(run.status, 0);
    assertEquals(run.calls, [
        '16 serial unset --version',
        '16 parallel UTC test',
        '16 parallel Pacific/Honolulu test',
    ]);
});

// Deno reads a DENO_JOBS that names no count as one worker,
// so the suite would run serially and say nothing.
Deno.test('test memory refuses a worker count that is none',
async () => {
    for (const jobs of ['abc', '0', '-4', '4x', ' 4']) {
        const run = await denoCalls(
            ['memory'], { DENO_JOBS: jobs }, 'the script',
        );
        assertStrictEquals(run.status, 1, jobs);
        assertMatch(run.stderr, /DENO_JOBS/, jobs);
        // The version door asks before the step reads the
        // count; no pass runs.
        assertEquals(run.calls, [`${jobs} serial unset --version`], jobs);
    }
});

// The count is the memory suite's alone: the steps after
// it, and a browser or Postgres suite validate goes on to,
// keep deno's own. Validate runs the lint for real, over a
// copy of this checkout's working tree.
Deno.test('test validate hands the worker count to no other step',
async () => {
    const run = await denoCalls(
        ['validate'], {}, 'the working tree',
    );
    assertStrictEquals(run.status, 0, run.stderr);
    // The version door's call heads the run and each of
    // the two generators it runs.
    assertEquals(run.calls, [
        'unset serial unset --version',
        'unset serial unset --version',
        'unset serial unset check',
        '4 parallel UTC test',
        '4 parallel Pacific/Honolulu test',
        'unset serial unset --version',
        'unset serial unset run',
        'unset serial unset --version',
        'unset serial unset run',
    ]);
});

type TempRun = {
    readonly status: number;
    readonly stderr: string;
    // The TMPDIR the run was given.
    readonly given: string;
    // The TMPDIR each of the stand-in's test calls saw.
    readonly seen: readonly string[];
    // Those of them still there after the run.
    readonly remaining: readonly string[];
    // What the TMPDIR the run was given holds after it.
    readonly left: readonly string[];
};

// The memory suite in a replica, handed a TMPDIR of the
// test's own, with a stand-in `deno` that leaves a
// directory in whatever TMPDIR it is handed, as a test or
// a script it spawns can, and exits STATUS. The version
// door's call is no test call: the stand-in answers it
// with the pinned version first.
async function memoryRunTemp(status: number): Promise<TempRun> {
    const results: TempRun[] = [];
    await withRepository(async (repository) => {
        const stubs = join(repository.dir, 'stubs');
        const given = join(repository.dir, 'tmp');
        const log = join(repository.dir, 'tmpdirs.log');
        await Deno.mkdir(stubs);
        await Deno.mkdir(given);
        Deno.writeTextFileSync(
            join(stubs, 'deno'),
            '#!/bin/bash\n'
            + PINNED_DENO_ANSWER
            + 'mktemp -d "$TMPDIR/left-behind.XXXXXX" > /dev/null'
            + ' || exit 2\n'
            + `printf '%s\\n' "$TMPDIR" >> "${log}"\n`
            + `exit ${status}\n`,
            { mode: 0o755 },
        );
        Deno.writeTextFileSync(log, '');
        copyFromCheckout(
            repository.repo, [TEST, ...GATE_LIBRARIES],
        );
        await commitAll(repository.repo, 'The test script');
        const run = await runInReplica(
            repository, `./${TEST}`, ['memory'],
            { PATH: `${stubs}:${searchPath()}`, TMPDIR: given },
        );
        const logText = Deno.readTextFileSync(log);
        const seen = logText === ''
            ? []
            : logText.trimEnd().split('\n');
        results.push({
            status: run.status,
            stderr: run.stderr,
            given,
            seen,
            remaining: seen.filter((dir) => existsSync(dir)),
            left: [...Deno.readDirSync(given)]
                .map((entry) => entry.name),
        });
    });
    return results[0]!;
}

// A test that leaves a temp directory, or a script it
// spawns, leaves it in a directory the run made in its
// TMPDIR, one for both passes, and the run removes that
// directory as it ends, green or red: the TMPDIR it was
// given holds nothing, and no pass's TMPDIR is left.
Deno.test('test memory leaves nothing in its TMPDIR',
async () => {
    const green = await memoryRunTemp(0);
    assertStrictEquals(green.status, 0, green.stderr);
    assertStrictEquals(green.seen.length, 2);
    assertStrictEquals(green.seen[0], green.seen[1]);
    const red = await memoryRunTemp(1);
    assertStrictEquals(red.status, 1, red.stderr);
    assertStrictEquals(red.seen.length, 1);
    for (const run of [green, red]) {
        for (const dir of run.seen) {
            assertStrictEquals(dirname(dir), run.given);
        }
        assertEquals(run.remaining, []);
        assertEquals(run.left, []);
    }
});

Deno.test('test unknown suite exits 1 with usage',
async () => {
    const result = await runTest(['bogus']);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/test/);
});

// Each script that does a step's work asks the result
// cache at its own door. test does three steps itself and
// execs the scripts that do the other two, which keeps
// their process ids the ones a signal reaches.
Deno.test('test asks the result cache for its own three steps',
() => {
    const src = Deno.readTextFileSync('bin/test');
    assertMatch(src, /\. "\$BIN\/sha-result-cache-lib"/);
    assertMatch(src, /replay_or_run memory -- .*run_memory/);
    assertMatch(src, /replay_or_run lint -- .*run_lint/);
    assertMatch(
        src, /replay_or_run api-docs -- .*run_api_docs/,
    );
    assertNotMatch(src, /replay_or_run (postgres|browser)/);
    assertMatch(
        src, /postgres\) exec "\$BIN\/test-postgres" ;;/,
    );
    assertMatch(
        src, /browser\) exec "\$BIN\/test-browser" ;;/,
    );
    assertNotMatch(
        src, /most-recently-validated-sha|already validated/,
    );
    assertNotMatch(src, /MOST_RECENTLY_VALIDATED_SHA_PATH/);
    assertNotMatch(src, /WORKING_TREE_PORCELAIN/);
    assertNotMatch(src, /VALIDATE_OK|validate-ok/);
});

Deno.test('validate composes cached and uncached steps',
() => {
    const body = functionBody(
        Deno.readTextFileSync('bin/test'), 'run_validate',
    );
    const order = [
        'run_check',
        'replay_or_run_memory',
        'replay_or_run_lint',
        'run_schema',
        'replay_or_run_api_docs',
    ].map((step) => body.indexOf(step));
    assert(order.every((at) => at >= 0), 'a step is missing');
    assertEquals(order, order.toSorted((a, b) => a - b));
    assertNotMatch(
        body, /^\s*run_(memory|lint|api_docs)\b/m,
    );
});

// check and schema repeat in under a second; a cache
// over them would guard a cost that is not there.
Deno.test('check and schema run every time', () => {
    const src = Deno.readTextFileSync('bin/test');
    assertNotMatch(src, /replay_or_run.*run_(check|schema)/);
    assertNotMatch(src, /replay_or_run (check|schema)/);
});

Deno.test('test dispatcher names combinations', () => {
    const src = Deno.readTextFileSync('bin/test');
    assertMatch(src, /validate browser/);
    assertMatch(src, /validate \[--syntax\]/);
    assertNotMatch(src, /VALIDATE_OK/);
    assertNotMatch(src, /validate-ok/);
});

Deno.test('validate --syntax is check and records nothing',
() => {
    const src = Deno.readTextFileSync('bin/test');
    const at = src.indexOf('"$1" = "--syntax"');
    assert(at >= 0, '--syntax branch missing');
    const end = src.indexOf('elif', at);
    assert(end > at, '--syntax branch unclosed');
    const branch = src.slice(at, end);
    assertMatch(branch, /run_check/);
    assertNotMatch(branch, /run_memory/);
    assertNotMatch(branch, /run_validate/);
    assertNotMatch(branch, /most-recently-validated-sha/);
    assertNotMatch(branch, /replay_or_run/);
    // check has no entry to write, so a syntax pass
    // cannot excuse a later full validate.
    assertNotMatch(
        functionBody(src, 'run_check'), /replay_or_run/,
    );
});

Deno.test('validate --syntax rejects an extra argument',
async () => {
    const result = await runTest([
        'validate', '--syntax', 'browser',
    ]);
    assertStrictEquals(result.status, 1);
    assertMatch(result.stderr, /Usage: \.\/bin\/test/);
});

// A replay returns to its caller, which
// tests/sha-result-cache.test.ts pins, so a validate that
// replays every step still reaches the suite after it.
Deno.test('validate browser reaches the browser suite', () => {
    const src = Deno.readTextFileSync('bin/test');
    const comboAt = src.indexOf('"$1" = "browser"');
    assert(comboAt >= 0, 'browser combination missing');
    const comboEnd = src.indexOf('elif', comboAt + 1);
    assert(comboEnd > comboAt, 'browser combo unclosed');
    const combo = src.slice(comboAt, comboEnd);
    const runAt = combo.indexOf('run_validate');
    const execAt = combo.indexOf('exec "$BIN/test-browser"');
    assert(runAt >= 0, 'run_validate missing in combo');
    assert(execAt >= 0, 'test-browser exec missing');
    assert(
        runAt < execAt,
        'browser exec before run_validate',
    );
});

// bin/test-postgres asks at its own door, with Docker,
// the minted stack, and its teardown all inside the step:
// a replay needs none of them.
Deno.test('test-postgres asks the result cache at its own door',
() => {
    const src = Deno.readTextFileSync('bin/test-postgres');
    assertMatch(src, /\. "\$BIN\/sha-result-cache-lib"/);
    const suite = functionBody(src, 'postgres_suite');
    assertMatch(suite, /command -v docker/);
    assertMatch(suite, /mint_compose_env 8080/);
    assertMatch(suite, /trap compose_down_once EXIT INT TERM/);
    assertMatch(suite, /docker compose up -d --wait postgres/);
    assertMatch(suite, /tests\/pg-acceptance\.test\.ts/);
    assertMatch(
        src, /\nreplay_or_run postgres -- .*postgres_suite\n/,
    );
});

// compose-lib's mint and teardown are exercised through
// bin/measure in tests/measure-wrapper.test.ts.
Deno.test('test-postgres mints its stack through compose-lib',
() => {
    const src = Deno.readTextFileSync('bin/test-postgres');
    assertMatch(src, /\. "\$BIN\/compose-lib"/);
    assertMatch(src, /mint_compose_env 8080/);
    assertMatch(
        src,
        /COMPOSE_PROJECT_NAME="fa-test-postgres-\$\$"/,
    );
    assertMatch(
        src,
        /\n    FA_SCHEMA_NAME="fa_test_\$\(date \+%s\)_\$\$"\n/,
    );
    assertMatch(src, /\n    export FA_SCHEMA_NAME\n/);
    assertMatch(src, /trap compose_down_once EXIT INT TERM/);
    assertNotMatch(src, /openssl rand/);
    assertNotMatch(src, /docker compose -p/);
});

// An attached Chrome is one browser for every file, so
// only a run that launches its own Chromes runs its
// files together. The guard stands inside the step the
// result cache asks about: a replay schedules nothing.
Deno.test('test-browser runs files together only unattached',
() => {
    const src = Deno.readTextFileSync('bin/test-browser');
    const suite = functionBody(src, 'browser_suite');
    const guard = "    SCHEDULE=''\n"
        + '    if [ -z "${FA_CHROME_DEBUG_URL:-}" ]; then\n'
        + "        SCHEDULE='--parallel'\n";
    assert(suite.includes(guard), 'unattached guard missing');
    const named = src.split('\n').filter((line) =>
        !line.trimStart().startsWith('#')
        && line.includes('--parallel')
    );
    assertStrictEquals(named.length, 1);
    assertMatch(
        suite, /deno test --frozen --no-check \$SCHEDULE /,
    );
});

// A file with no run seed named seeds its own, so a run
// that forgot to land one would stay green and seed once
// per file. The script names the seed in the run's
// directory and lands it before any file starts, inside
// the step the result cache asks about: a replay lands
// none.
Deno.test('test-browser lands one seed before the files',
() => {
    const suite = functionBody(
        Deno.readTextFileSync('bin/test-browser'),
        'browser_suite',
    );
    const named = 'export FA_BROWSER_SEED='
        + '"$RUN_DIR/seed.json"\n';
    const run = 'deno run --frozen'
        + ' --allow-env=FA_JWT_HMAC_SIGNING_KEY \\\n'
        + '        --allow-write="$RUN_DIR" \\\n';
    const landed = 'tests/browser/land-run-seed.ts'
        + ' "$FA_BROWSER_SEED"\n';
    const namedAt = suite.indexOf(named);
    const runAt = suite.indexOf(run);
    const landedAt = suite.indexOf(landed);
    const filesAt = suite.indexOf('deno test --frozen');
    assert(namedAt >= 0, 'run seed not named');
    assert(runAt > namedAt, 'landing not scoped');
    assert(
        landedAt === runAt + run.length + '        '.length,
        'run seed not landed',
    );
    assert(filesAt > landedAt, 'files start before the seed');
});

// Only bin/test-browser knows which browser it will
// drive, so it asks the result cache at its own door,
// naming the browser by what Chrome says it is: Chrome
// replaces itself in place, and a path would not see it.
// The run's directory and the trap that removes it are
// the step's own, so a replay makes neither.
Deno.test('test-browser asks the result cache per browser',
() => {
    const src = Deno.readTextFileSync('bin/test-browser');
    assertMatch(src, /source "\$BIN\/sha-result-cache-lib"/);
    const suite = functionBody(src, 'browser_suite');
    assertMatch(suite, /mktemp -d/);
    assertMatch(suite, /trap 'rm -rf "\$RUN_DIR"' EXIT/);
    assertMatch(suite, /bundle_client "\$BUNDLE"/);
    assertMatch(suite, /tests\/browser\/\*\.test\.ts/);
    // Each ask's command is the timed suite, so a replay
    // is never a sample.
    const timed = ' -- \\\n'
        + "        timed './bin/test browser' browser_suite\n";
    assertStringIncludes(
        src, 'replay_or_run "browser $FA_CHROME_DEBUG_URL"' + timed,
    );
    assertMatch(src, /BROWSER="\$\("\$FA_CHROME" --version/);
    // A Chrome that says nothing names no browser.
    assertMatch(src, /&& \[ -n "\$BROWSER" \]\nthen\n/);
    assertStringIncludes(
        src, 'replay_or_run "browser $BROWSER"' + timed,
    );
});

// The ZIP build crosses the five-second line and leaves
// a file, so it asks the result cache and names its ZIP,
// which a replay proves first. The --no-zip build
// measured under the line and builds every time.
Deno.test('build replays only its ZIP', () => {
    const src = Deno.readTextFileSync('bin/build');
    assertMatch(src, /source "\$BIN\/sha-result-cache-lib"/);
    const work = functionBody(src, 'build');
    assertMatch(work, /bundle_client "\$BUILD_DIR\/site"/);
    assertMatch(work, /deno compile --frozen/);
    assertMatch(work, /zip -r "\$SERVER_ZIP" \./);
    const noZipAt = src.indexOf(
        '\nif [ "$NO_ZIP" = true ]; then\n',
    );
    const elseAt = src.indexOf('\nelse\n', noZipAt);
    assert(noZipAt >= 0, 'the --no-zip branch is missing');
    assert(elseAt > noZipAt, 'the ZIP branch is missing');
    const noZip = src.slice(noZipAt, elseAt);
    assertMatch(
        noZip, /^    timed '\.\/bin\/build --no-zip' build$/m,
    );
    assertNotMatch(noZip, /replay_or_run/);
    assertStringIncludes(
        src.slice(elseAt),
        'replay_or_run build "$SERVER_ZIP"'
        + " -- timed './bin/build' build\n",
    );
});

Deno.test('test-postgres alone hands tests the root URL',
() => {
    const src = Deno.readTextFileSync('bin/test-postgres');
    assertMatch(
        src,
        /\n    FA_POSTGRES_ROOT_URL="\$\(compose_postgres_url/,
    );
    assertMatch(src, /\n    export FA_POSTGRES_ROOT_URL\n/);
    assertMatch(src, /fa_root "\$FA_POSTGRES_ROOT_PASSWORD"/);
});

Deno.test('test-postgres seeds and logs the api in first',
() => {
    const src = Deno.readTextFileSync('bin/test-postgres');
    let at = 0;
    for (
        const step of [
            'docker compose up -d --wait postgres',
            'server/postgres-seed.ts --bootstrap',
            'compose_api_login',
            'tests/pg-fence.test.ts',
        ]
    ) {
        const found = src.indexOf(step, at);
        assert(found >= at, `${step} missing or out of order`);
        at = found + step.length;
    }
    assertNotMatch(
        src,
        /FA_POSTGRES_API_PASSWORD=|echo .*PASSWORD/,
    );
});

// An operator's shell may export a login URL; the memory
// run hands its suite none, so no pg file turns itself on
// there. A deno first on PATH records the login URL names
// each pass hands it; the version door's call, which comes
// before the step and is no pass, it answers with the
// pinned version first. The script refuses a dirty tree,
// so it runs in a repository of the test's own
// (tests/fixtures/script-replica.ts).
Deno.test('test memory hands its suite no login URL',
async () => {
    await withRepository(async (repository) => {
        const stubs = join(repository.dir, 'stubs');
        const record = join(repository.dir, 'record');
        await Deno.mkdir(stubs);
        Deno.writeTextFileSync(
            join(stubs, 'deno'),
            '#!/bin/sh\n'
            + PINNED_DENO_ANSWER
            + `echo ran >> "${record}"\n`
            + 'env | grep -E "^FA_POSTGRES_(ROOT|OWNER|API)_URL="'
            + ` | cut -d= -f1 >> "${record}"\n`
            + 'exit 0\n',
            { mode: 0o755 },
        );
        copyFromCheckout(
            repository.repo, [TEST, ...GATE_LIBRARIES],
        );
        await commitAll(repository.repo, 'The test script');
        const loopback = 'postgres://u:p@127.0.0.1:5432/fa_ledger';
        const run = await runInReplica(
            repository, `./${TEST}`, ['memory'],
            {
                PATH: `${stubs}:${searchPath()}`,
                FA_POSTGRES_ROOT_URL: loopback,
                FA_POSTGRES_OWNER_URL: loopback,
                FA_POSTGRES_API_URL: loopback,
            },
        );
        assertStrictEquals(run.status, 0, run.stderr);
        assertStrictEquals(
            Deno.readTextFileSync(record),
            'ran\nran\n',
        );
    });
});
