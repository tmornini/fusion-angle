import type { DbAdapter, VisiblePair } from './db.ts';
import {
    SECONDS_PER_DAY,
    ValidationError,
    type Id,
} from '../shared/types.ts';
import { byAtThenIdAscending } from '../shared/identifier.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { sha256Hex } from '../shared/digest.ts';
import { generateSecret } from '../shared/secret.ts';
import {
    assertOnlyKeys,
    pickIdentifier,
    validateTimestampField,
} from './validators.ts';
import {
    PII_DOCUMENT_NAME,
    type ParentSibling,
} from './message-pair.ts';
import { memberPiiAddressOf } from './address-holder.ts';
import { bodyOf, headDocumentOf } from './derive-documents.ts';
import {
    deriveCredentialHeadsFor,
    deriveIdentityKind,
    identityPrefixFor,
    latestPasswordCredential,
    piiEntityOf,
    type CredentialHead,
} from './derive-identity-spine.ts';

// The set-password ticket: a single-use, expiring document
// that authorizes one server-formed password credential. An
// invitation and forgot password each mint one, and the
// set-password redemption judges it and spends it.
//
// A ticket is named by the sha256 of its token, as a code
// document is by its code's. The token is 32 random bytes,
// mailed, and at rest nowhere while it is live: no body,
// secrets line, or log holds it, so its digest is all the
// ledger keeps of it, and 256 random bits need no salt to
// stay hidden. A presented token is found by that digest,
// an exact read of one (path, name). No stored token
// exists to compare it with, so nothing here needs a
// constant-time compare.
//
// The body is { identity_id, expires_at } and holds no
// address. fa_api reads the whole of a ticket: its name,
// path, body, requester, and stamp.
//
// Spent, expired, and superseded are derived from the
// ledger. Nothing stores them.

export const PASSWORD_TICKETS_PATH =
    '/authentication/password-tickets/';

// Sixty minutes.
export const FORGOT_TICKET_LIFETIME_SECONDS = 60 * 60;

// Fourteen days: the longest an invitation's ticket lives,
// whatever lifetime the client chose for the invitation.
export const INVITATION_TICKET_LIFETIME_SECONDS =
    14 * SECONDS_PER_DAY;

// When the ticket an invitation or a Resend mints expires:
// the earlier of the invitation's expires_at and requestAt,
// the minting request's stamp, plus the cap. The two are
// compared as instants. The cap is written to the
// millisecond, its last three digits zero, so at one
// millisecond it is the earlier, or the same instant.
export function invitationTicketExpiry(
    invitationExpiresAt: string,
    requestAt: string,
): string {
    const cap = addUtcSeconds(
        requestAt, INVITATION_TICKET_LIFETIME_SECONDS,
    );
    return Date.parse(invitationExpiresAt) < Date.parse(cap)
        ? invitationExpiresAt
        : cap;
}

export interface PasswordTicket {
    // Mailed. Nothing that lands the ticket stores it.
    readonly token: string;
    // sha256(token) in hex: the ticket document's name.
    readonly name: string;
}

export async function mintPasswordTicket(): Promise<PasswordTicket> {
    const token = generateSecret();
    return { token, name: await passwordTicketNameOf(token) };
}

export async function passwordTicketNameOf(
    token: string,
): Promise<string> {
    return sha256Hex(token);
}

// A ticket's state: whose password it sets, and until when.
interface PasswordTicketEntity {
    readonly identity_id: Id;
    readonly expires_at: string;
}

const PASSWORD_TICKET_BODY_KEYS: readonly string[] = [
    'identity_id', 'expires_at',
];

// The one gate a ticket's state passes, formed or read.
function validatePasswordTicketEntity(
    body: Record<string, unknown>,
): PasswordTicketEntity {
    assertOnlyKeys(
        body, PASSWORD_TICKET_BODY_KEYS, 'PasswordTicketEntity',
    );
    return {
        identity_id: pickIdentifier(body, 'identity_id'),
        expires_at: validateTimestampField(
            body, 'expires_at', 'PasswordTicketEntity',
        ),
    };
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

// The ticket PUT, a handler genesis: { identity_id,
// expires_at }. Its latch is never-written, so a spent
// ticket's name never lands again. A name that is no sha256
// in hex is refused and not repeated: it could be a token,
// and a name rests in a column fa_api reads.
export function passwordTicketSibling(
    name: string,
    identityId: Id,
    expiresAt: string,
): ParentSibling {
    if (!SHA256_HEX.test(name)) {
        throw new Error(
            'a password ticket is named by a sha256 in hex',
        );
    }
    return {
        method: 'PUT',
        path: PASSWORD_TICKETS_PATH,
        name,
        state: {
            ...validatePasswordTicketEntity({
                identity_id: identityId,
                expires_at: expiresAt,
            }),
        },
        condition: { kind: 'never-written', declarer: 'handler' },
    };
}

// Why a ticket does not redeem:
//   unknown     no document has its name;
//   spent       its head is a DELETE;
//   expired     its expires_at is not after the request;
//   superseded  a password credential of its identity
//               landed after it;
//   no-address  its identity is not a person with an
//               address: its identity PII is a tombstone
//               or holds none, or, never written, its
//               seats' member PII hold none.
// A door answers every one alike and logs the kind. A
// refusal carries nothing else of the ticket or of its
// identity, so no answer can say more.
export type TicketRefusal =
    | 'unknown' | 'spent' | 'expired' | 'superseded'
    | 'no-address';

// Where a live ticket's address is: the person's live
// identity PII, or the member PII of the seats of a person
// whose identity PII was never written, which the first
// password gives them as their sign-in address.
export type TicketAddress =
    | { readonly source: 'identity-pii' }
    | { readonly source: 'member-pii'; readonly email: string };

export type TicketVerdict =
    | { readonly kind: 'refused'; readonly reason: TicketRefusal }
    | {
        readonly kind: 'live';
        readonly identityId: Id;
        readonly ticketHeadId: Id;
        readonly address: TicketAddress;
    };

function refused(reason: TicketRefusal): TicketVerdict {
    return { kind: 'refused', reason };
}

// A stored ticket the gate refuses is the store's fault, as
// a credential head that is no PUT is: an Error, so the
// request is a 500. A ValidationError would answer 400 with
// its words on the wire. It names the pair and repeats
// nothing the pair holds, so a log may keep it whole.
function storedTicketOf(head: VisiblePair): PasswordTicketEntity {
    const body = bodyOf(head.response);
    try {
        return validatePasswordTicketEntity(body);
    } catch (fault) {
        if (!(fault instanceof ValidationError)) throw fault;
        throw new Error(
            'stored password ticket is malformed: '
                + PASSWORD_TICKETS_PATH + ' (' + head.id + ')',
        );
    }
}

// The ledger's own order, (response_at, pair id).
function landedAfter(
    credential: CredentialHead,
    ticket: VisiblePair,
): boolean {
    return byAtThenIdAscending(
        { at: credential.landedAt, id: credential.pairId },
        { at: ticket.response_at, id: ticket.id },
    ) > 0;
}

// Reads the ticket head, the identity's credential heads,
// its identity document, and its PII head, then, where that
// slot holds no pair, its seats' member PII, each only while
// every condition before it holds. Live only when the head
// is a PUT; its expires_at is after requestAt (the
// redeeming request's stamp, never a second clock read);
// no password credential of its identity, of any status,
// landed after it by (response_at, pair id); and the
// identity is a person with an address. The address is one
// of three cases:
//   no identity PII ever written: the one address its
//     seats' member PII hold, in any seat state; none is
//     no-address, and two are the store's fault, thrown;
//   a live identity PII with a non-empty email: the
//     identity PII;
//   a tombstone, or a live identity PII whose email is
//     empty: no-address.
// The reads are not one snapshot: the redemption latches
// the ticket head, and reads the address's holder again
// under the identity-creation hold where it writes a
// genesis. A credential head that is no PUT throws in its
// derive, and nothing here catches it.
export async function judgePasswordTicket(
    db: DbAdapter,
    name: string,
    requestAt: string,
): Promise<TicketVerdict> {
    const head = await db.messagePairs.getHeadPair(
        PASSWORD_TICKETS_PATH, name,
    );
    if (head === null) return refused('unknown');
    if (head.method !== 'PUT') return refused('spent');
    const ticket = storedTicketOf(head);
    if (ticket.expires_at <= requestAt) return refused('expired');
    const identityId = ticket.identity_id;
    const latest = latestPasswordCredential(
        await deriveCredentialHeadsFor(db, identityId),
    );
    if (latest !== null && landedAfter(latest, head)) {
        return refused('superseded');
    }
    if (await deriveIdentityKind(db, identityId) !== 'person') {
        return refused('no-address');
    }
    const piiHead = await db.messagePairs.getHeadPair(
        identityPrefixFor(identityId), PII_DOCUMENT_NAME,
    );
    if (piiHead === null) {
        const email = await memberPiiAddressOf(db, identityId);
        if (email === undefined) return refused('no-address');
        return {
            kind: 'live',
            identityId,
            ticketHeadId: head.id,
            address: { source: 'member-pii', email },
        };
    }
    if (piiHead.method !== 'PUT') return refused('no-address');
    const pii = piiEntityOf(identityId, headDocumentOf(piiHead));
    if (pii.email === '') return refused('no-address');
    return {
        kind: 'live',
        identityId,
        ticketHeadId: head.id,
        address: { source: 'identity-pii' },
    };
}
