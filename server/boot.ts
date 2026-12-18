// Fail-fast boot. Argv → build → env → outbox → pool →
// UTF8 → legacy → ledger root → privileges → listen. No
// DDL; seed with ./bin/postgres-seed.
// One mint process: do not run two of these.

import { fromFileUrl } from '@std/path';
import { servedDbAdapter } from '../api/db-backed.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import type { NotificationLimits } from
    '../api/notification-hub.ts';
import {
    connectPostgres,
    listenConnectorFor,
    PostgresBell,
    type SqlClient,
} from '../api/postgres-client.ts';
import { mailOf, type Mail, type MailPurpose } from '../api/mail.ts';
import { ACCESS_TTL_SECONDS } from '../api/token-lifetimes.ts';
import { DRAIN_TIMEOUT_MS, listenHttp } from './http-server.ts';
import {
    type ClientAddressSource,
    clientAddressSourceOf,
} from './client-address.ts';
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
    HEARTBEAT_NOT_BELOW_ACCESS_TTL,
    HEARTBEAT_SECONDS_MALFORMED,
    STREAMS_PER_IDENTITY_ABOVE_PROCESS,
    STREAMS_PER_IDENTITY_MALFORMED,
    STREAMS_PER_PROCESS_MALFORMED,
    requiredEnvBy,
    SIGNING_KEY_MIN_BYTES,
    SIGNING_KEY_TOO_SHORT,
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
    // FA_CLIENT_ADDRESS as given, which the listening line
    // names, and where it says to read a caller's address.
    readonly clientAddress: string;
    readonly clientAddressSource: ClientAddressSource;
    readonly notifications: NotificationLimits;
}

export type EnvReader =
    (name: string) => string | undefined;

// Digits with no leading zero: no sign, point, exponent,
// or space, which Number() would read.
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

// A required value read as an integer of at least one,
// refused by its own message, which never holds the value.
function positiveIntegerOf(
    raw: string,
    malformed: string,
): number {
    const value = Number(raw);
    if (!POSITIVE_INTEGER.test(raw)
        || !Number.isSafeInteger(value)) {
        throw new Error(malformed);
    }
    return value;
}

// The three limits a served adapter's hub holds; none has
// a default (spec D7).
function readNotificationLimits(
    read: EnvReader,
): NotificationLimits {
    const streamsPerIdentity = positiveIntegerOf(
        requiredEnvBy('FA_NOTIFICATION_STREAMS_PER_IDENTITY', read),
        STREAMS_PER_IDENTITY_MALFORMED,
    );
    const streamsPerProcess = positiveIntegerOf(
        requiredEnvBy('FA_NOTIFICATION_STREAMS_PER_PROCESS', read),
        STREAMS_PER_PROCESS_MALFORMED,
    );
    const heartbeatSeconds = positiveIntegerOf(
        requiredEnvBy('FA_NOTIFICATION_HEARTBEAT_SECONDS', read),
        HEARTBEAT_SECONDS_MALFORMED,
    );
    if (streamsPerIdentity > streamsPerProcess) {
        throw new Error(STREAMS_PER_IDENTITY_ABOVE_PROCESS);
    }
    // A stream that ends before its first heartbeat is a
    // failed open to the client.
    if (heartbeatSeconds >= ACCESS_TTL_SECONDS) {
        throw new Error(HEARTBEAT_NOT_BELOW_ACCESS_TTL);
    }
    return { streamsPerIdentity, streamsPerProcess, heartbeatSeconds };
}

export function readListenEnv(
    read: EnvReader,
): ListenEnv {
    const postgresUrl = requiredEnvBy('FA_POSTGRES_API_URL', read);
    const jwtHmacSigningKey = requiredEnvBy(
        'FA_JWT_HMAC_SIGNING_KEY', read,
    );
    // RFC 7518 section 3.2: an HS256 key is at least as long
    // as its hash output, 32 bytes, counted in UTF-8.
    if (enc.encode(jwtHmacSigningKey).length
        < SIGNING_KEY_MIN_BYTES) {
        throw new Error(SIGNING_KEY_TOO_SHORT);
    }
    const portRaw = requiredEnvBy('FA_PORT', read);
    const port = Number(portRaw);
    if (!Number.isInteger(port)
        || port < 1
        || port > 65535) {
        throw new Error(
            'FA_PORT must be an integer 1-65535',
        );
    }
    // No default: socket in production makes every visitor
    // one client, and the header on an open port lets anyone
    // choose their own count.
    const clientAddress = requiredEnvBy('FA_CLIENT_ADDRESS', read);
    return {
        postgresUrl,
        jwtHmacSigningKey,
        port,
        clientAddress,
        clientAddressSource: clientAddressSourceOf(clientAddress),
        notifications: readNotificationLimits(read),
    };
}

export interface RunningHttp {
    readonly port: number;
    readonly notifications: NotificationLimits;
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

// What the listening line says of the mail env: the
// transport's kind, and under a provider the stream of each
// purpose, which is no secret, and which two swapped would
// misroute where boot cannot see and the operator can.
export function listeningMailFieldsOf(env: MailEnv):
    | { readonly mailTransport: 'outbox' }
    | {
        readonly mailTransport: 'provider';
        readonly mailStreams: Readonly<Record<MailPurpose, string>>;
    } {
    if (env.transport.kind === 'outbox') {
        return { mailTransport: env.transport.kind };
    }
    return {
        mailTransport: env.transport.kind,
        mailStreams: env.transport.streams,
    };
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
    // The bell's LISTEN attempt takes the pool's bounds; it
    // connects on the first stream's open, never here.
    const bell = new PostgresBell(listenConnectorFor(
        listenEnv.postgresUrl,
        {
            statementTimeoutMs: STATEMENT_TIMEOUT_MS,
            acquireTimeoutMs: POOL_ACQUIRE_TIMEOUT_MS,
        },
    ));
    // A refused gate or a failed listen ends the bell, then
    // the pool, and rethrows; a listening server holds both
    // until close.
    try {
        await assertBootable(sql);
        const adapter = servedDbAdapter(
            new PostgresBackend(sql),
            async () => {},
            listenEnv.notifications,
            bell,
        );
        const listener = await listenHttp({
            adapter,
            staticRoot,
            port: listenEnv.port,
            clientAddress: listenEnv.clientAddressSource,
            commit: build,
            mail,
        });
        return {
            port: listener.port,
            notifications: listenEnv.notifications,
            // Streams end, then HTTP closes, then the LISTEN
            // connection, then the pool (spec D8), so the
            // listener's close waits on no stream. Each step
            // runs whatever the one before it did.
            close: async () => {
                try {
                    adapter.notifications.release();
                } finally {
                    try {
                        await listener.close();
                    } finally {
                        await endBellThenPool(bell, sql);
                    }
                }
            },
        };
    } catch (error: unknown) {
        await endBellThenPool(bell, sql);
        throw error;
    }
}

// The pool ends whatever the bell's end does. The bell's
// end takes the drain's bound, so a stalled database holds
// it no longer than a slow client holds the listener.
async function endBellThenPool(
    bell: PostgresBell,
    sql: SqlClient,
): Promise<void> {
    try {
        await bell.end(DRAIN_TIMEOUT_MS);
    } finally {
        await sql.end();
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
// line names the mail transport's kind and a provider's
// streams, and no line holds anything else of the mail env:
// FA_MAIL_API_KEY is a secret, and an outbox's path leads
// to live links.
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
        // The listener stands before the line is written,
        // so whoever reads the line may end the server at
        // once.
        installSigterm(() => running.close());
        Deno.stdout.writeSync(enc.encode(
            JSON.stringify({
                at: logStampUtc(),
                level: 'info',
                message: 'listening',
                port: running.port,
                gitSha: build.sha,
                streamsPerIdentity:
                    running.notifications.streamsPerIdentity,
                streamsPerProcess:
                    running.notifications.streamsPerProcess,
                heartbeatSeconds:
                    running.notifications.heartbeatSeconds,
                clientAddress: listenEnv.clientAddress,
                ...listeningMailFieldsOf(mailEnv),
            }) + '\n',
        ));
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
