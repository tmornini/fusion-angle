// The memory sender, in a module of its own that no boot
// path imports, as backend-memory.ts stands to db.ts: a
// build that serves can only send through a sender boot
// made from the env.

import type {
    MailMessage,
    MailOutcome,
    MailSender,
} from './mail.ts';

export const alwaysSent: (message: MailMessage) => MailOutcome =
    () => ({ kind: 'sent' });

// Keeps every message in memory, in order; `answer`
// decides each outcome. The API documentation's replay
// and the tests use it; no boot path imports this module.
export class MemoryMailSender implements MailSender {
    readonly #answer: (message: MailMessage) => MailOutcome;
    readonly #messages: MailMessage[] = [];

    constructor(answer: (message: MailMessage) => MailOutcome) {
        this.#answer = answer;
    }

    get messages(): readonly MailMessage[] {
        return [...this.#messages];
    }

    // async, so an answer that throws rejects the promise.
    async postMailMessage(
        message: MailMessage,
    ): Promise<MailOutcome> {
        this.#messages.push(message);
        return this.#answer(message);
    }
}
