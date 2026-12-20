import type { DbAdapter } from './db.ts';
import type { Mail, MailOutcome } from './mail.ts';
import {
    formWriteMessagePair,
    runStateWrite,
    type AuthMessagePairSeed,
} from './message-pair.ts';
import { identityByEmail } from './authentication.ts';
import { personHasAccount } from './sign-up-links.ts';
import {
    deriveIdentityKind,
    deriveIdentityPiiRows,
} from './derive-identity-spine.ts';
import {
    FORGOT_TICKET_LIFETIME_SECONDS,
    mintPasswordTicket,
    passwordTicketSibling,
} from './password-tickets.ts';
import {
    forgotPasswordMessage,
    setPasswordLinkOf,
} from './mail-messages.ts';
import { normalizedEmail } from '../shared/mailbox.ts';
import {
    errorJson,
    HTTP_ACCEPTED,
    HTTP_BAD_REQUEST,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import {
    SYSTEM_MEMBER_ID,
    type IdentityPiiEntity,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { isMailbox, MAX_MAILBOX_LENGTH } from
    '../shared/mailbox.ts';

// Forgot password: POST authentication/password-tickets/
// { email }. Anyone may ask, so the answer must say nothing:
// a well-formed request is answered 202 {} before anything
// is read, and the work that may mail a link runs after it,
// supervised. Nothing in the answer, its bytes or its
// timing, can then depend on whether the address names
// anyone. Only the caller's own input can be refused: a
// malformed body (400), or an address asked for too often
// (429), which the forgot counter judges by the address
// alone.
//
// The work, after the answer: normalize the address, find
// the identity sign-in would match, and when it is a person
// with an account (personHasAccount) at a live address, land
// the received request and a ticket in one statement, then
// mail the link to the address the person holds. A person an
// invitation made who has no account yet has no password to
// forget and is mailed nothing: the invitation's Resend and,
// while their identity PII was never written, sign-up serve
// them. Its outcome is logged by kind with the request id.
// No log line, error, or outcome holds the address, the
// token, or the link: the one place a link exists is the
// message handed to the sender.

// The longest address the door takes, a mailbox's. It also
// bounds the forgot counter's keys.
export const MAX_EMAIL_LENGTH = MAX_MAILBOX_LENGTH;

// The door's one refusal of a body, whatever is wrong with
// it: it repeats nothing the body held.
export const ADDRESS_REQUEST_REFUSED =
    'the body must be { "email": a mailbox address of at most '
    + MAX_EMAIL_LENGTH + ' characters }';

// The forgot counter's refusal, the throttle's own words.
// Sign-up's address counter refuses in them too.
export const TOO_MANY_REQUESTS = 'too many requests';

// The supervisor's label for the work, and the line it logs.
const PASSWORD_TICKET_WORK = 'password ticket';
const PASSWORD_TICKET_REQUEST_LOGGED = 'password ticket request';

// What the work came to:
//   no-match     the address names no person with an
//                account at a live address: no one, a
//                non-person, or a person an invitation made
//                who has no account yet;
//   not-landed   the statement did not land, so nothing was
//                sent;
//   sent, refused, unreachable
//                the sender's outcome for the mail.
type TicketRequestOutcome =
    | 'no-match'
    | 'not-landed'
    | MailOutcome['kind'];

// The normalized address the body asks for: its one key,
// `email`, a string that is a mailbox once normalized
// (shared/mailbox.ts), so of at most MAX_EMAIL_LENGTH
// characters and never ''. Undefined for any other body.
// The mailbox is judged after normalizing, since lowercasing
// can lengthen a text: what passes is its own normalization,
// as a sign-up link's address must be. Sign-up's door takes
// it too, so the two refuse the same bodies.
export function requestedAddressOf(
    body: Record<string, unknown>,
): string | undefined {
    const keys = Object.keys(body);
    if (keys.length !== 1 || keys[0] !== 'email') return undefined;
    const email = body['email'];
    if (typeof email !== 'string') return undefined;
    const address = normalizedEmail(email);
    return isMailbox(address) ? address : undefined;
}

// The door. Validates the body (400), counts the normalized
// address in mail.caps.forgot (429 past it), schedules the
// work, and answers 202 {}. It awaits nothing, so it reads
// nothing before it answers.
export function receivePasswordTicketRequest(
    adapter: DbAdapter,
    mail: Mail,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
): Response {
    const address = requestedAddressOf(body);
    if (address === undefined) {
        return errorJson(
            ADDRESS_REQUEST_REFUSED, HTTP_BAD_REQUEST,
        );
    }
    if (!mail.caps.forgot.admits(address)) {
        return errorJson(TOO_MANY_REQUESTS, HTTP_TOO_MANY_REQUESTS);
    }
    mail.supervisor.run(
        PASSWORD_TICKET_WORK,
        seed.requestId,
        async () => {
            const outcome = await ticketRequestOutcome(
                adapter, mail, address, body, seed,
            );
            console.info(PASSWORD_TICKET_REQUEST_LOGGED, {
                requestId: seed.requestId,
                outcome,
            });
        },
    );
    return Response.json({}, { status: HTTP_ACCEPTED });
}

// The identity sign-in matches by this address
// (identityByEmail), and its PII, when it is a person with
// an account: a listed PII slot is a live one, and the
// address is never '', so it is a live address. The PII
// rows are read once, here, so the work asks
// personHasAccount, not addressStandingOf, which would read
// them again.
async function accountHolding(
    adapter: DbAdapter,
    address: string,
): Promise<IdentityPiiEntity | undefined> {
    const rows = await deriveIdentityPiiRows(adapter);
    const identityId = identityByEmail(rows, address);
    if (identityId === null) return undefined;
    if (await deriveIdentityKind(adapter, identityId) !== 'person') {
        return undefined;
    }
    if (!await personHasAccount(adapter, identityId)) {
        return undefined;
    }
    return rows.find((row) => row.id === identityId);
}

// Mint and hash, form both pairs, then the statement alone;
// the send follows its commit. Nothing here runs inside a
// transaction but the statement.
async function ticketRequestOutcome(
    adapter: DbAdapter,
    mail: Mail,
    address: string,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
): Promise<TicketRequestOutcome> {
    const person = await accountHolding(adapter, address);
    if (person === undefined) return 'no-match';
    const { id, email } = person;
    const ticket = await mintPasswordTicket();
    const received = await formWriteMessagePair({
        ...seed,
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        organization: undefined,
        // A ticket's mint rings nobody, as a token's does.
        event: EVENT_FOR_NOBODY,
        responseBody: {},
        responseStatus: HTTP_ACCEPTED,
    });
    // A statement that does not land answers with a body
    // naming the ticket's path and digest: it is neither
    // logged nor answered.
    const written = await runStateWrite(adapter, {
        kind: 'siblings',
        received,
        siblings: [passwordTicketSibling(
            ticket.name,
            id,
            addUtcSeconds(
                seed.requestAt, FORGOT_TICKET_LIFETIME_SECONDS,
            ),
        )],
        reader: { sees: 'whole' },
        answer: { kind: 'received' },
    });
    if (written.outcome !== 'land') return 'not-landed';
    const sent = await mail.sender.postMailMessage(
        forgotPasswordMessage(
            email,
            // The link hints no name: this door mails only a
            // person who holds live identity PII, and the link
            // asks no name of such a person and refuses one.
            setPasswordLinkOf(mail.publicOrigin, ticket.token, false),
        ),
    );
    return sent.kind;
}
