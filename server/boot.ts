// Fail-fast boot. Argv → build → env → outbox → pool →
// UTF8 → legacy → ledger root → privileges → listen. No
// DDL; seed with ./bin/postgres-seed.
// One mint process: do not run two of these.

import { fromFileUrl } from '@std/path';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { mailOf, type Mail } from '../api/mail.ts';
import { listenHttp } from './http-server.ts';
import {
    mailSenderFor,
    prepareOutbox,
    readMailEnv,
    type MailEnv,
} from './mail-env.ts';
import {
    STATEMENT_TIMEOUT_MS,
    POOL_ACQUIRE_TIMEOUT_MS,
    NO_ARGUMENTS,
    requiredEnvBy,
    assertBootable,
    bootErrorMessage,
} from './postgres-gate.ts';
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
import {
    type BuildFields,
    buildMismatchFields,
    readGitSha,
    readWorktreeCommit,
    resolveRunningCommit,
} from './git-sha.ts';
import type { RunningCommit } from '../shared/system-status.ts';

const enc = new TextEncoder();

export {
    STATEMENT_TIMEOUT_MS,
    POOL_ACQUIRE_TIMEOUT_MS,
    UTF8_REQUIRED,
    LEDGER_ROOT_ABSENT,
    NO_ARGUMENTS,
    assertUtf8,
    assertLedgerRoot,
    assertBootable,
    bootErrorMessage,
} from './postgres-gate.ts';

export interface ListenEnv {
    readonly postgresUrl: string;
    readonly jwtHmacSigningKey: string;
    readonly port: number;
    readonly trustedProxyHops: string | undefined;
}

export type EnvReader =
    (name: string) => string | undefined;

export function readListenEnv(
    read: EnvReader,
): ListenEnv {
    const postgresUrl = requiredEnvBy('FA_POSTGRES_API_URL', read);
    const jwtHmacSigningKey = requiredEnvBy(
        'FA_JWT_HMAC_SIGNING_KEY', read,
    );
    const portRaw = requiredEnvBy('FA_PORT', read);
    const port = Number(portRaw);
    if (!Number.isInteger(port)
        || port < 1
        || port > 65535) {
        throw new Error(
            'FA_PORT must be an integer 1-65535',
        );
    }
    const hops = read('FA_TRUSTED_PROXY_HOPS');
    return {
        postgresUrl,
        jwtHmacSigningKey,
        port,
        trustedProxyHops:
            hops !== undefined && hops !== ''
                ? hops
                : undefined,
    };
}

export interface RunningHttp {
    readonly port: number;
    close(): Promise<void>;
}

// The one read of FA_GIT_SHA, proven against the build
// before any other env is read.
export async function resolveBuild(
    read: EnvReader,
    argv: readonly string[],
    commit?: RunningCommit,
): Promise<RunningCommit> {
    if (argv.length > 0) {
        throw new Error(NO_ARGUMENTS);
    }
    return resolveRunningCommit(
        readGitSha(read),
        // Spec decision 3: serve alone falls back to the
        // worktree's log, never to a value for FA_GIT_SHA.
        commit ?? await readWorktreeCommit(read),
    );
}

// The mail a server sends through, from its env. An
// outbox is proven here, before anything connects or
// listens: that it can be written, so one that cannot is
// a boot refusal and never a send that failed later, and
// that no one but its owner can list it.
async function mailFor(env: MailEnv): Promise<Mail> {
    const sender = mailSenderFor(env);
    if (env.transport.kind === 'outbox') {
        await prepareOutbox(env.transport.directory);
    }
    return mailOf(sender, env.publicOrigin, Date.now);
}

// The env is read by main, so every refusal of it comes
// before the pool opens.
export async function boot(
    listenEnv: ListenEnv,
    staticRoot: string,
    build: RunningCommit,
    mail: Mail,
): Promise<RunningHttp> {
    setPasswordHasher(scryptHash);
    setScryptDerive(scryptDerive);
    const sql = connectPostgres(listenEnv.postgresUrl, {
        statementTimeoutMs: STATEMENT_TIMEOUT_MS,
        acquireTimeoutMs: POOL_ACQUIRE_TIMEOUT_MS,
    });
    // A refused gate or a failed listen releases the pool
    // and rethrows; a listening server holds it until close.
    try {
        await assertBootable(sql);
        const adapter = new BackedDbAdapter(
            new PostgresBackend(sql),
            async () => {},
            () => {},
        );
        const listener = await listenHttp({
            adapter,
            staticRoot,
            port: listenEnv.port,
            ...(listenEnv.trustedProxyHops !== undefined
                ? {
                    trustedProxyHops:
                        listenEnv.trustedProxyHops,
                }
                : {}),
            commit: build,
            mail,
        });
        return {
            port: listener.port,
            close: async () => {
                await listener.close();
                await sql.end();
            },
        };
    } catch (error: unknown) {
        await sql.end();
        throw error;
    }
}

function installSigterm(
    close: () => Promise<void>,
): void {
    Deno.addSignalListener('SIGTERM', () => {
        void close().then(
            () => Deno.exit(0),
            () => Deno.exit(1),
        );
    });
}

export async function main(
    siteRoot: URL,
    args: readonly string[],
    commit?: RunningCommit,
): Promise<number> {
    const read: EnvReader = (name) => Deno.env.get(name);
    try {
        const build = await resolveBuild(read, args, commit);
        return await runServe(siteRoot, read, build);
    } catch (error: unknown) {
        writeBootFailure(error, buildMismatchFields(error));
        return 1;
    }
}

// Every line from here on names the build. The listening
// line names the mail transport's kind, and no line holds
// anything else of the mail env: FA_MAIL_API_KEY is a
// secret, and an outbox's path leads to live links.
async function runServe(
    siteRoot: URL,
    read: EnvReader,
    build: RunningCommit,
): Promise<number> {
    try {
        const listenEnv = readListenEnv(read);
        const mailEnv = readMailEnv(read);
        const running = await boot(
            listenEnv,
            fromFileUrl(siteRoot),
            build,
            await mailFor(mailEnv),
        );
        Deno.stdout.writeSync(enc.encode(
            JSON.stringify({
                at: logStampUtc(),
                level: 'info',
                message: 'listening',
                port: running.port,
                gitSha: build.sha,
                mailTransport: mailEnv.transport.kind,
            }) + '\n',
        ));
        installSigterm(() => running.close());
    } catch (error: unknown) {
        writeBootFailure(error, { gitSha: build.sha });
        return 1;
    }
    // Returning would Deno.exit the compiled binary, so
    // the listening path never settles this promise.
    return await new Promise<never>(() => {});
}

// bootErrorMessage collapses anything off the allowlist to
// 'boot failed', so FA_POSTGRES_API_URL cannot ride a raw
// message into the logs. The fault's code rides only a
// masked failure: a safe message already says what went
// wrong.
function writeBootFailure(
    error: unknown,
    build: BuildFields,
): void {
    const message = bootErrorMessage(error);
    const code = errorCodeOf(error);
    Deno.stderr.writeSync(enc.encode(
        JSON.stringify({
            at: logStampUtc(),
            level: 'error',
            message,
            ...build,
            ...(message === 'boot failed' && code !== undefined
                ? { code }
                : {}),
        }) + '\n',
    ));
}
