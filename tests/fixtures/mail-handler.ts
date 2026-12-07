import {
    requestHandlerFor,
    type ApiRequestHandler,
} from '../../api/api.ts';
import {
    mailOf,
    type Mail,
    type MailMessage,
    type MailOutcome,
} from '../../api/mail.ts';
import { MemoryMailSender } from '../../api/mail-memory.ts';
import { TEST_COMMIT } from './running-commit.ts';

// The origin a test's mailed links name.
export const MAIL_TEST_ORIGIN = 'https://fusionangle.test';

// The API over a memory sender, for a test that reaches a
// mail door. Await mail.supervisor.settled() before
// reading the sender or the ledger.
export function mailHandler(
    answer: (message: MailMessage) => MailOutcome,
): {
    readonly handle: ApiRequestHandler;
    readonly mail: Mail;
    readonly sender: MemoryMailSender;
} {
    const sender = new MemoryMailSender(answer);
    const mail = mailOf(sender, MAIL_TEST_ORIGIN, Date.now);
    return {
        handle: requestHandlerFor(TEST_COMMIT, mail),
        mail,
        sender,
    };
}
