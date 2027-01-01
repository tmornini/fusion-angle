// Boot's mail env: seven names, each required or refused by
// rule and none defaulted, so no build serves with a mail
// setting that silently does nothing. FA_MAIL_API_KEY is a
// secret: it is read here and kept in the value this
// returns, and no refusal and no log repeats it.

import { isAbsolute, join } from '@std/path';
import type { MailPurpose, MailSender } from '../api/mail.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { isMailbox } from '../shared/mailbox.ts';
import type { EnvReader } from './boot.ts';
import {
    isMailApiKeyHeaderable,
    MAIL_ATTEMPT_TIMEOUT_MS,
    MAIL_ATTEMPTS,
    MAIL_BACKOFF_CAP_MS,
    MAIL_ENDPOINT,
    MAIL_VENDOR_NAME,
    providerMailSender,
} from './mail-provider.ts';
import {
    OUTBOX_FILE_MODE,
    OUTBOX_WRITE_TIMEOUT_MS,
    outboxMailSender,
} from './mail-outbox.ts';
import {
    MAIL_API_KEY_MALFORMED,
    MAIL_API_KEY_MISSING,
    MAIL_API_KEY_REFUSED,
    MAIL_FROM_MALFORMED,
    MAIL_STREAM_INVITATION_REFUSED,
    MAIL_STREAM_PASSWORD_RESET_REFUSED,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_TRANSPORT_MALFORMED,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    OUTBOX_NOT_PRIVATE,
    OUTBOX_NOT_WRITABLE,
    PUBLIC_ORIGIN_MALFORMED,
} from './mail-refusals.ts';
import { requiredEnvBy } from './postgres-gate.ts';

// Each refusal is a constant naming the variable and its
// rule, never its value.
export {
    MAIL_API_KEY_MALFORMED,
    MAIL_API_KEY_MISSING,
    MAIL_API_KEY_REFUSED,
    MAIL_FROM_MALFORMED,
    MAIL_STREAM_INVITATION_REFUSED,
    MAIL_STREAM_PASSWORD_RESET_REFUSED,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_TRANSPORT_MALFORMED,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    OUTBOX_NOT_PRIVATE,
    OUTBOX_NOT_WRITABLE,
    PUBLIC_ORIGIN_MALFORMED,
} from './mail-refusals.ts';

export type MailTransport =
    | { readonly kind: 'outbox'; readonly directory: string }
    | {
        readonly kind: 'provider';
        readonly apiKey: string;
        readonly streams: Readonly<Record<MailPurpose, string>>;
    };

export interface MailEnv {
    readonly transport: MailTransport;
    readonly from: string;
    readonly publicOrigin: string;
}

// The variable that names each purpose's stream.
const MAIL_STREAM_VARIABLES: Readonly<Record<MailPurpose, string>> = {
    'sign-up': 'FA_MAIL_STREAM_SIGN_UP',
    'invitation': 'FA_MAIL_STREAM_INVITATION',
    'password-reset': 'FA_MAIL_STREAM_PASSWORD_RESET',
};

// Each stream variable and its refusal beside an outbox,
// which sends on none.
const MAIL_STREAM_REFUSALS: readonly (readonly [string, string])[] = [
    [MAIL_STREAM_VARIABLES['sign-up'], MAIL_STREAM_SIGN_UP_REFUSED],
    [
        MAIL_STREAM_VARIABLES['invitation'],
        MAIL_STREAM_INVITATION_REFUSED,
    ],
    [
        MAIL_STREAM_VARIABLES['password-reset'],
        MAIL_STREAM_PASSWORD_RESET_REFUSED,
    ],
];

const PROVIDER = 'provider';
const PROVIDER_PREFIX = 'provider:';
const OUTBOX_PREFIX = 'outbox:';

// The hosts a mailed link may name over http.
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
    'localhost', '127.0.0.1', '[::1]',
]);

// A directory boot makes will hold live links, so it is
// its owner's alone. One that exists keeps its mode.
const OUTBOX_DIRECTORY_MODE = 0o700;

// The separators that end a path, but for the root's own.
const TRAILING_SEPARATORS = /(?<=[^/])\/+$/;

// The bits that let group or others list a directory.
const OUTBOX_LISTABLE_BITS = 0o044;

// Whether a directory keeps its files from other users. A
// message file is 0644, so its directory is all that
// keeps it: it is a directory itself, never a symbolic
// link to one, and neither group nor others may list it.
// 0700, which boot makes, and 0733, which compose mounts
// (others enter and write, and never list), both pass.
// The owner is not asked: under compose the host's user
// owns the directory and the image's user writes it. A
// platform that reports no mode proves nothing.
function keepsItsFiles(found: Deno.FileInfo): boolean {
    return found.isDirectory
        && !found.isSymlink
        && found.mode !== null
        && (found.mode & OUTBOX_LISTABLE_BITS) === 0;
}

// A provider names the vendor the adapter knows, judged
// before its key, and the key is required with it, in a
// form its header holds whole, and a stream for each
// purpose; the key and each stream are refused with an
// outbox, so a production env pointed at a disk by mistake
// fails loudly. The outbox directory is kept as it was
// given, never canonicalized: boot proves it by writing
// it, and a spelling the server may not write is refused
// there.
function mailTransportOf(
    transport: string,
    apiKey: string | undefined,
    streams: EnvReader,
): MailTransport {
    const keyGiven = apiKey !== undefined && apiKey !== '';
    if (transport === PROVIDER || transport === PROVIDER_PREFIX) {
        throw new Error(MAIL_VENDOR_MISSING);
    }
    if (transport.startsWith(PROVIDER_PREFIX)) {
        const vendor = transport.slice(PROVIDER_PREFIX.length);
        if (vendor !== MAIL_VENDOR_NAME) {
            throw new Error(MAIL_VENDOR_UNKNOWN);
        }
        if (!keyGiven) throw new Error(MAIL_API_KEY_MISSING);
        if (!isMailApiKeyHeaderable(apiKey)) {
            throw new Error(MAIL_API_KEY_MALFORMED);
        }
        const streamOf = (purpose: MailPurpose): string =>
            requiredEnvBy(MAIL_STREAM_VARIABLES[purpose], streams);
        return {
            kind: 'provider',
            apiKey,
            streams: {
                'sign-up': streamOf('sign-up'),
                'invitation': streamOf('invitation'),
                'password-reset': streamOf('password-reset'),
            },
        };
    }
    if (!transport.startsWith(OUTBOX_PREFIX)) {
        throw new Error(MAIL_TRANSPORT_MALFORMED);
    }
    const directory = transport.slice(OUTBOX_PREFIX.length);
    if (!isAbsolute(directory)) {
        throw new Error(MAIL_TRANSPORT_MALFORMED);
    }
    if (keyGiven) throw new Error(MAIL_API_KEY_REFUSED);
    for (const [name, refused] of MAIL_STREAM_REFUSALS) {
        const stream = streams(name);
        if (stream !== undefined && stream !== '') {
            throw new Error(refused);
        }
    }
    return { kind: 'outbox', directory };
}

// An origin exactly as a URL spells one, so every mailed
// link is formed from it with no joining rule: https, or
// http for a loopback host alone.
function publicOriginOf(value: string): string {
    if (!URL.canParse(value)) {
        throw new Error(PUBLIC_ORIGIN_MALFORMED);
    }
    const url = new URL(value);
    const loopbackHttp = url.protocol === 'http:'
        && LOOPBACK_HOSTS.has(url.hostname);
    if (url.origin !== value
        || (url.protocol !== 'https:' && !loopbackHttp)) {
        throw new Error(PUBLIC_ORIGIN_MALFORMED);
    }
    return value;
}

// Every name read once, none defaulted. FA_MAIL_API_KEY
// and the streams are read under every transport: absent
// is required with provider; present is refused with
// outbox:.
export function readMailEnv(read: EnvReader): MailEnv {
    const transport = requiredEnvBy('FA_MAIL_TRANSPORT', read);
    const apiKey = read('FA_MAIL_API_KEY');
    // Each read once, under every transport.
    const streams: Readonly<Record<string, string | undefined>> =
        Object.fromEntries(Object.values(MAIL_STREAM_VARIABLES)
            .map((name) => [name, read(name)]));
    const from = requiredEnvBy('FA_MAIL_FROM', read);
    const publicOrigin = requiredEnvBy('FA_PUBLIC_ORIGIN', read);
    const mailTransport = mailTransportOf(
        transport, apiKey, (name) => streams[name],
    );
    // A mailbox (shared/mailbox.ts), which the outbox writes
    // as one line. The raw value is tested, never trimmed
    // into acceptance.
    if (!isMailbox(from)) {
        throw new Error(MAIL_FROM_MALFORMED);
    }
    return {
        transport: mailTransport,
        from,
        publicOrigin: publicOriginOf(publicOrigin),
    };
}

// What every step of the proof throws on: the refusal
// alone, with no cause, since the fault's own message
// names the path.
function refuseOutbox(): never {
    throw new Error(OUTBOX_NOT_WRITABLE);
}

// The same for what boot must see of the directory: one
// it cannot examine, a missing read grant (NotCapable)
// included, is not proven, and is refused as one that
// fails.
function refuseUnproven(): never {
    throw new Error(OUTBOX_NOT_PRIVATE);
}

// Creates the directory (recursive), proves that it keeps
// its files, then writes and removes a probe file. A
// directory that cannot be made or written, a missing
// write grant (NotCapable) included, throws
// OUTBOX_NOT_WRITABLE; one that is a symbolic link, or
// that group or others can list, throws
// OUTBOX_NOT_PRIVATE, before anything is written there.
// Boot calls it before it listens, so an outbox that
// cannot be written never reads as 'unreachable' at send
// time, and none that others can list is ever sent to.
// The proof is of the directory as boot found it: to swap
// it afterwards takes write on its parent directory.
export async function prepareOutbox(
    directory: string,
): Promise<void> {
    const probe = join(
        directory, '.probe-' + generateIdentifier(),
    );
    await Deno.mkdir(directory, {
        recursive: true,
        mode: OUTBOX_DIRECTORY_MODE,
    }).catch(refuseOutbox);
    // lstat, never stat: a link is judged, not followed. The
    // platform follows one that a separator trails.
    const found = await Deno.lstat(
        directory.replace(TRAILING_SEPARATORS, ''),
    ).catch(refuseUnproven);
    if (!keepsItsFiles(found)) refuseUnproven();
    // Written as a message is, so the probe proves a send.
    await Deno.writeTextFile(probe, '', {
        createNew: true,
        mode: OUTBOX_FILE_MODE,
        signal: AbortSignal.timeout(OUTBOX_WRITE_TIMEOUT_MS),
    }).catch(refuseOutbox);
    await Deno.remove(probe).catch(refuseOutbox);
}

// A backoff's wait, on the platform's timer.
function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// The sender for a transport: a provider's is the adapter
// at Postmark's endpoint, as FA_MAIL_FROM, on its streams.
export function mailSenderFor(env: MailEnv): MailSender {
    if (env.transport.kind === 'outbox') {
        return outboxMailSender(env.transport.directory, env.from);
    }
    return providerMailSender({
        apiKey: env.transport.apiKey,
        from: env.from,
        streams: env.transport.streams,
        endpoint: MAIL_ENDPOINT,
        attempts: MAIL_ATTEMPTS,
        attemptTimeoutMs: MAIL_ATTEMPT_TIMEOUT_MS,
        backoffCapMs: MAIL_BACKOFF_CAP_MS,
        fetch: globalThis.fetch,
        sleep,
    });
}
