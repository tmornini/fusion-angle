import { assertEquals, assertStrictEquals } from '@std/assert';
import { join } from '@std/path';
import type { MailMessage } from '../api/mail.ts';
import { outboxMailSender } from '../server/mail-outbox.ts';
import { isIdentifier } from '../shared/identifier.ts';
import { scratchDirectories } from
    './fixtures/scratch-directory.ts';

// The outbox: where a server that sends no real mail leaves
// each message, one file apiece, for the operator to read.

const scratch = scratchDirectories('fa-mail-outbox-');

const FROM = 'mail@fusionangle.test';

const FIRST: MailMessage = {
    to: 'ann@example.com',
    purpose: 'password-reset',
    subject: 'Set your password',
    text: 'Open this link:\n\n'
        + 'https://fusionangle.test/auth/set-password.html'
        + '#token=first\n',
};

const SECOND: MailMessage = {
    to: 'bo@example.com',
    purpose: 'invitation',
    subject: 'You are invited',
    text: 'No final newline',
};

// The five parts as a file holds them: four lines, the
// purpose last, a blank line, and the text byte for byte.
function fileTextOf(message: MailMessage): string {
    return 'From: ' + FROM + '\n'
        + 'To: ' + message.to + '\n'
        + 'Subject: ' + message.subject + '\n'
        + 'Purpose: ' + message.purpose + '\n'
        + '\n'
        + message.text;
}

function namesIn(directory: string): string[] {
    return Array.from(
        Deno.readDirSync(directory), (entry) => entry.name,
    );
}

Deno.test('one message writes one file holding its five parts',
async () => {
    const outbox = scratch();
    const outcome = await outboxMailSender(outbox, FROM)
        .postMailMessage(FIRST);
    assertEquals(outcome, { kind: 'sent' });
    const names = namesIn(outbox);
    assertStrictEquals(names.length, 1);
    const name = names[0]!;
    assertStrictEquals(name.endsWith('.txt'), true);
    assertStrictEquals(
        isIdentifier(name.slice(0, -'.txt'.length)), true,
    );
    const path = join(outbox, name);
    assertStrictEquals(
        Deno.readTextFileSync(path), fileTextOf(FIRST),
    );
    // 0644, whatever the umask: under compose the image's
    // user writes the file and the host's user reads it.
    assertStrictEquals(Deno.statSync(path).mode! & 0o777, 0o644);
});

Deno.test('two messages write two files', async () => {
    const outbox = scratch();
    const sender = outboxMailSender(outbox, FROM);
    assertEquals(
        [
            await sender.postMailMessage(FIRST),
            await sender.postMailMessage(SECOND),
        ],
        [{ kind: 'sent' }, { kind: 'sent' }],
    );
    assertEquals(
        namesIn(outbox)
            .map((name) =>
                Deno.readTextFileSync(join(outbox, name)))
            .toSorted(),
        [fileTextOf(FIRST), fileTextOf(SECOND)].toSorted(),
    );
});

// Boot proved the directory, so a write that fails later is
// the disk's. The reason is the error's name: its message
// names the path, and the caller may record the reason.
Deno.test("a write that fails is unreachable, by the error's"
    + ' name alone',
async () => {
    const gone = join(scratch(), 'gone');
    assertEquals(
        await outboxMailSender(gone, FROM).postMailMessage(FIRST),
        { kind: 'unreachable', reason: 'NotFound' },
    );
});
