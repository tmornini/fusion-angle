// Operator seed verb. Serve has no DDL; genesis
// lives outside HTTP so credentials print once
// on an empty database only. Once the seed has
// committed, it names, as information, the
// rights only a superuser can take back that
// PUBLIC still holds.

import { BackedDbAdapter } from '../api/db-backed.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import {
    connectPostgres,
    type SqlClient,
} from '../api/postgres-client.ts';
import {
    POOL_ACQUIRE_TIMEOUT_MS,
    STATEMENT_TIMEOUT_MS,
    assertNoLegacyMessageTables,
    assertUtf8,
    requiredEnvBy,
} from './postgres-gate.ts';
import {
    parseSeedArgv,
    type SeedMode,
    seedErrorMessage,
    seedPostgres,
    serialPasswordHasher,
} from './seed.ts';
import {
    type BuildFields,
    buildMismatchFields,
    readGitSha,
    resolveRunningCommit,
} from './git-sha.ts';
import type { RunningCommit } from '../shared/system-status.ts';
import {
    setPasswordHasher,
    setScryptDerive,
} from '../shared/password-hash.ts';
import {
    scryptHash,
    scryptDerive,
} from './scrypt-hash.ts';
import { logStampUtc } from './log-stamp.ts';
import { errorCodeOf } from '../api/errors-postgres.ts';
import { ROOT_NAME, ROOT_PATH } from '../api/ledger-root.ts';
import {
    type PublicHolding,
    publicHoldings,
} from './postgres-holdings.ts';

const enc = new TextEncoder();

const USAGE =
    'Usage: postgres-seed --bootstrap|--mock-data\n';

// The seed has committed; only the information after it
// failed.
export const SEED_HOLDINGS_FAILED =
    'seeded; the public holdings report failed';

export async function seedMain(
    args: readonly string[],
    commit?: RunningCommit,
): Promise<number> {
    try {
        const parsed = parseSeedArgv(args);
        if (parsed.kind === 'help') {
            Deno.stdout.writeSync(enc.encode(USAGE));
            return 0;
        }
        if (parsed.kind === 'error') {
            Deno.stderr.writeSync(enc.encode(
                parsed.message + '\n' + USAGE,
            ));
            return 1;
        }
        const build = resolveRunningCommit(
            readGitSha((name) => Deno.env.get(name)),
            commit,
        );
        return await runSeed(parsed.mode, build);
    } catch (error: unknown) {
        writeSeedFailure(error, buildMismatchFields(error));
        return 1;
    }
}

// Every line from here on names the build.
async function runSeed(
    mode: SeedMode,
    build: RunningCommit,
): Promise<number> {
    try {
        setPasswordHasher(scryptHash);
        setScryptDerive(scryptDerive);
        const postgresUrl = requiredEnvBy(
            'FA_POSTGRES_OWNER_URL',
            (name) => Deno.env.get(name),
        );
        const sql: SqlClient = connectPostgres(
            postgresUrl,
            {
                statementTimeoutMs: STATEMENT_TIMEOUT_MS,
                acquireTimeoutMs: POOL_ACQUIRE_TIMEOUT_MS,
            },
        );
        try {
            await assertUtf8(sql);
            await assertNoLegacyMessageTables(sql);
            const adapter = new BackedDbAdapter(
                new PostgresBackend(sql),
                async () => {},
            );
            const rootPairHashHex = await seedPostgres(
                sql, adapter, mode, {
                    hashPassword: serialPasswordHasher(),
                    write: (chunk) => {
                        Deno.stdout.writeSync(
                            enc.encode(chunk),
                        );
                    },
                },
            );
            Deno.stderr.writeSync(enc.encode(
                JSON.stringify({
                    at: logStampUtc(),
                    level: 'info',
                    message: 'seeded',
                    gitSha: build.sha,
                    mode,
                    root: ROOT_PATH + ROOT_NAME,
                    pairHash: rootPairHashHex,
                }) + '\n',
            ));
            let holdings: readonly PublicHolding[];
            try {
                holdings = await publicHoldings(sql);
            } catch (error: unknown) {
                const code = errorCodeOf(error);
                Deno.stderr.writeSync(enc.encode(
                    JSON.stringify({
                        at: logStampUtc(),
                        level: 'warn',
                        message: SEED_HOLDINGS_FAILED,
                        gitSha: build.sha,
                        ...(code !== undefined ? { code } : {}),
                    }) + '\n',
                ));
                return 0;
            }
            for (const holding of holdings) {
                Deno.stderr.writeSync(enc.encode(
                    JSON.stringify({
                        at: logStampUtc(),
                        level: 'info',
                        message: 'public holds',
                        gitSha: build.sha,
                        holding,
                    }) + '\n',
                ));
            }
        } finally {
            await sql.end();
        }
        return 0;
    } catch (error: unknown) {
        writeSeedFailure(error, { gitSha: build.sha });
        return 1;
    }
}

// The fault's code rides only a masked failure: a safe
// message already says what went wrong.
function writeSeedFailure(
    error: unknown,
    build: BuildFields,
): void {
    const message = seedErrorMessage(error);
    const code = errorCodeOf(error);
    Deno.stderr.writeSync(enc.encode(
        JSON.stringify({
            at: logStampUtc(),
            level: 'error',
            message,
            ...build,
            ...(message === 'seed failed' && code !== undefined
                ? { code }
                : {}),
        }) + '\n',
    ));
}

if (import.meta.main) {
    Deno.exit(await seedMain(Deno.args));
}
