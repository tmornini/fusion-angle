// The outbox: the sender of a server that sends no real
// mail. Each message becomes a file for the operator to
// read. It is a sink and never a log: a file holds an
// address and a link that is a live secret until it is
// used or expires, so nothing here logs, and nothing of a
// message reaches an outcome.

import { join } from '@std/path';
import type {
    MailMessage,
    MailOutcome,
    MailSender,
} from '../api/mail.ts';
import { generateIdentifier } from '../shared/identifier.ts';

// A message is a few hundred bytes on the local disk; a
// write that has not finished by now is a stalled disk.
export const OUTBOX_WRITE_TIMEOUT_MS = 5_000;

// Its owner writes it and anyone may read it. Under
// compose the image's user writes into a directory the
// host mounted, and the host's user, another uid, reads
// the file: 0600 would hide every message from the
// operator. What keeps a message from other users is its
// directory, which boot proves before it listens
// (prepareOutbox): no one but its owner can list it, and
// a file's name is an identifier no one can guess.
export const OUTBOX_FILE_MODE = 0o644;

function fileTextOf(from: string, message: MailMessage): string {
    return 'From: ' + from + '\n'
        + 'To: ' + message.to + '\n'
        + 'Subject: ' + message.subject + '\n'
        + 'Purpose: ' + message.purpose + '\n'
        + '\n'
        + message.text;
}

// One file per message, <identifier>.txt, mode 0o644:
// From, To, Subject, and Purpose lines, a blank line, the
// text. The purpose is ours, so a test at any layer reads
// which stream a provider would have sent it on.
// A write failing after boot's probe (a full disk) is
// 'unreachable', its reason the error's name, never its
// message, which may hold the path.
export function outboxMailSender(
    directory: string,
    from: string,
): MailSender {
    return {
        async postMailMessage(message): Promise<MailOutcome> {
            try {
                await Deno.writeTextFile(
                    join(directory, generateIdentifier() + '.txt'),
                    fileTextOf(from, message),
                    {
                        createNew: true,
                        mode: OUTBOX_FILE_MODE,
                        signal: AbortSignal.timeout(
                            OUTBOX_WRITE_TIMEOUT_MS,
                        ),
                    },
                );
            } catch (error) {
                return {
                    kind: 'unreachable',
                    reason: error instanceof Error
                        ? error.name
                        : typeof error,
                };
            }
            return { kind: 'sent' };
        },
    };
}
