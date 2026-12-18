// Pure CLI defaults and gates for ./measure.
// Consumed by measure.ts (Node harness) and unit tests.

import { DEFAULT_PROFILE_PAGES } from
    './measure-profile-core.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';

export const DEFAULT_RUNS = 25;
export const DEFAULT_BUDGET_SIGMAS = 1.5;
export const MEASURE_DEMO_EMAIL = seedAddress('tony.stark');
export const MEASURE_SERVER_ENTRY = './fusion-angle';
export const MEASURE_SEED_COMMAND = './bin/postgres-seed';

export type MeasureServeEnv = {
    postgresUrl: string;
    jwtHmacSigningKey: string;
    mailFrom: string;
};

// The one directory the compiled binary may write, which
// deno resolves against the directory it is launched from.
export const MEASURE_SERVER_OUTBOX = 'fa-outbox';

// The origin the measured server serves, on a free port.
export function measureOrigin(port: number): string {
    return `http://127.0.0.1:${port}`;
}

// What the measured server is handed: the wrapper's minted
// login, key, and sender; its port; links naming the
// origin it serves; and the outbox where it is launched,
// named by that directory's canonical path, the one
// spelling its write permission admits. A named overlay, not a
// spread: the child still inherits PATH and the operator's
// PG* tuning.
export function measureServerEnv(
    serve: MeasureServeEnv,
    canonicalLaunchDirectory: string,
    port: number,
): Record<string, string> {
    return {
        FA_POSTGRES_API_URL: serve.postgresUrl,
        FA_JWT_HMAC_SIGNING_KEY: serve.jwtHmacSigningKey,
        FA_PORT: String(port),
        FA_MAIL_TRANSPORT: 'outbox:' + canonicalLaunchDirectory
            + '/' + MEASURE_SERVER_OUTBOX,
        FA_MAIL_FROM: serve.mailFrom,
        FA_PUBLIC_ORIGIN: measureOrigin(port),
    };
}

export function measureSeedArgs(): string[] {
    return ['--postgres', 'local', '--mock-data'];
}

// The api login the server connects as exists once the
// seed has made fa_api, so it runs between seed and serve.
export const MEASURE_API_LOGIN_COMMAND = 'bash';

export function measureApiLoginArgs(): string[] {
    return ['-c', '. ./bin/compose-lib && compose_api_login'];
}

// Why the api login child failed: its exit or signal, then
// psql's reason from its stderr, never dropped.
export function apiLoginFailure(ended: {
    readonly code: number;
    readonly signal: string | null;
    readonly stderr: string;
}): string {
    const how = ended.signal === null
        ? 'exit ' + ended.code
        : 'signal ' + ended.signal;
    const reason = ended.stderr.trim();
    return 'api login failed: ' + how
        + (reason === '' ? '' : ': ' + reason);
}

export function measureServerArgs(): string[] {
    return ['serve'];
}

export function isVisualizeOnly(
    f: MeasureCliFlags,
): boolean {
    return f.visualize
        && !f.check
        && !f.record
        && !f.writeBudgets
        && !f.profile
        && f.pages === null
        && !f.runsExplicit
        && f.baseUrl === null;
}

export function needsLocalMeasureServer(
    f: MeasureCliFlags,
): boolean {
    return !isVisualizeOnly(f) && f.baseUrl === null;
}

export function readMeasureServeEnv(
    env: MeasureEnv,
): { kind: 'ok'; env: MeasureServeEnv }
    | { kind: 'error'; message: string } {
    const postgresUrl = env.FA_POSTGRES_API_URL;
    if (postgresUrl === undefined || postgresUrl === '') {
        return {
            kind: 'error',
            message: 'missing required env FA_POSTGRES_API_URL',
        };
    }
    const jwtHmacSigningKey = env.FA_JWT_HMAC_SIGNING_KEY;
    if (
        jwtHmacSigningKey === undefined
        || jwtHmacSigningKey === ''
    ) {
        return {
            kind: 'error',
            message:
                'missing required env'
                + ' FA_JWT_HMAC_SIGNING_KEY',
        };
    }
    const mailFrom = env.FA_MAIL_FROM;
    if (mailFrom === undefined || mailFrom === '') {
        return {
            kind: 'error',
            message: 'missing required env FA_MAIL_FROM',
        };
    }
    return {
        kind: 'ok',
        env: { postgresUrl, jwtHmacSigningKey, mailFrom },
    };
}

export function passwordFromSeedReveal(
    text: string,
    username: string,
): string | null {
    const prefix = username + '\t';
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\r$/, '');
        if (!line.startsWith(prefix)) continue;
        const secret = line.slice(prefix.length);
        if (secret.length === 0) return null;
        return secret;
    }
    return null;
}

export function lastJsonLogMessage(
    text: string,
): string | null {
    let found: string | null = null;
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\r$/, '').trim();
        if (!line.startsWith('{')) continue;
        try {
            const parsed = JSON.parse(line) as {
                message?: unknown;
            };
            if (
                typeof parsed.message === 'string'
                && parsed.message.length > 0
            ) {
                found = parsed.message;
            }
        } catch {
            // ignore non-JSON
        }
    }
    return found;
}

export type MeasureCliFlags = {
    check: boolean;
    record: boolean;
    writeBudgets: boolean;
    visualize: boolean;
    profile: boolean;
    pages: string[] | null;
    runs: number;
    runsExplicit: boolean;
    baseUrl: string | null;
    password: string | null;
};

export type MeasureCli = MeasureCliFlags & {
    budgetSigmas: number;
};

export type MeasureEnv =
    Readonly<Record<string, string | undefined>>;

export type ParseMeasureResult =
    | { kind: 'ok'; cli: MeasureCli }
    | { kind: 'help' }
    | { kind: 'error'; message: string };

export function finalizeMeasureCli(
    f: MeasureCliFlags,
): { kind: 'ok'; cli: MeasureCliFlags }
    | { kind: 'error'; message: string } {
    // Partial record illegal (full registry only).
    if (f.record && f.pages !== null) {
        return {
            kind: 'error',
            message:
                '--record requires a full registry'
                + ' sweep (omit --pages)',
        };
    }
    // write-budgets also requires full registry.
    if (f.writeBudgets && f.pages !== null) {
        return {
            kind: 'error',
            message:
                '--write-budgets requires a full'
                + ' registry sweep (omit --pages)',
        };
    }
    // Bare → full ceremony: record + write-budgets
    // + visualize + DEFAULT_RUNS.
    const bare =
        !f.check
        && !f.record
        && !f.writeBudgets
        && !f.visualize
        && !f.profile
        && f.pages === null
        && !f.runsExplicit
        && f.baseUrl === null;
    if (bare) {
        return {
            kind: 'ok',
            cli: {
                ...f,
                record: true,
                writeBudgets: true,
                visualize: true,
                runs: DEFAULT_RUNS,
            },
        };
    }
    return { kind: 'ok', cli: f };
}

function stripTrailingSlashes(url: string): string {
    let out = url;
    while (out.endsWith('/')) {
        out = out.slice(0, -1);
    }
    return out;
}

export function parseMeasureArgv(
    argv: readonly string[],
    env: MeasureEnv = {},
): ParseMeasureResult {
    let check = false;
    let record = false;
    let writeBudgets = false;
    let budgetSigmas = DEFAULT_BUDGET_SIGMAS;
    let pages: string[] | null = null;
    let runs = DEFAULT_RUNS;
    let visualize = false;
    let profile = false;
    let runsExplicit = false;
    let baseUrl: string | null = null;
    let password: string | null = null;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]!;
        if (a === '--help' || a === '-h') {
            return { kind: 'help' };
        }
        if (a === '--check') {
            check = true;
            continue;
        }
        if (a === '--record') {
            record = true;
            continue;
        }
        if (a === '--write-budgets') {
            writeBudgets = true;
            continue;
        }
        if (a === '--visualize') {
            visualize = true;
            continue;
        }
        if (a === '--profile') {
            profile = true;
            continue;
        }
        if (a === '--budget-sigmas') {
            const v = argv[++i];
            if (
                v === undefined
                || !Number.isFinite(Number(v))
                || Number(v) < 0
            ) {
                return {
                    kind: 'error',
                    message:
                        '--budget-sigmas requires a'
                        + ' non-negative number',
                };
            }
            budgetSigmas = Number(v);
            continue;
        }
        if (a === '--pages') {
            const v = argv[++i];
            if (v === undefined || v.length === 0) {
                return {
                    kind: 'error',
                    message:
                        '--pages requires a'
                        + ' comma-separated list of'
                        + ' registry keys',
                };
            }
            pages = v.split(',')
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
            if (pages.length === 0) {
                return {
                    kind: 'error',
                    message: '--pages list is empty',
                };
            }
            continue;
        }
        if (a === '--runs') {
            const v = argv[++i];
            if (
                v === undefined
                || !/^[1-9]\d*$/.test(v)
            ) {
                return {
                    kind: 'error',
                    message:
                        '--runs requires a positive'
                        + ' integer',
                };
            }
            runs = Number(v);
            runsExplicit = true;
            continue;
        }
        if (a === '--base-url') {
            const v = argv[++i];
            if (v === undefined || v.length === 0) {
                return {
                    kind: 'error',
                    message: '--base-url requires a URL',
                };
            }
            const trimmed = stripTrailingSlashes(v);
            if (trimmed.length === 0) {
                return {
                    kind: 'error',
                    message: '--base-url requires a URL',
                };
            }
            baseUrl = trimmed;
            continue;
        }
        if (a === '--password') {
            const v = argv[++i];
            if (v === undefined || v.length === 0) {
                return {
                    kind: 'error',
                    message:
                        '--password requires a value',
                };
            }
            password = v;
            continue;
        }
        return {
            kind: 'error',
            message: `Unknown flag: ${a}`,
        };
    }
    if (password === null) {
        const fromEnv = env.FA_MEASURE_PASSWORD;
        if (
            fromEnv !== undefined
            && fromEnv.length > 0
        ) {
            password = fromEnv;
        }
    }
    if (baseUrl !== null && password === null) {
        return {
            kind: 'error',
            message:
                '--base-url requires --password or'
                + ' FA_MEASURE_PASSWORD',
        };
    }
    // Profile defaults before finalize so --profile is
    // never treated as bare ceremony. Heaviest page-init
    // pages, one run (counts deterministic for a seed).
    if (profile && pages === null) {
        pages = [...DEFAULT_PROFILE_PAGES];
    }
    if (profile && !runsExplicit) {
        runs = 1;
    }
    const finalized = finalizeMeasureCli({
        check,
        record,
        writeBudgets,
        visualize,
        profile,
        pages,
        runs,
        runsExplicit,
        baseUrl,
        password,
    });
    if (finalized.kind === 'error') {
        return finalized;
    }
    return {
        kind: 'ok',
        cli: {
            ...finalized.cli,
            budgetSigmas,
        },
    };
}
