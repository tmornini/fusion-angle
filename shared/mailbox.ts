// A mailbox as the product stores, matches, and mails it:
// exactly one @ with text on each side, at most
// MAX_MAILBOX_LENGTH characters, and in it no whitespace,
// no control character, and none of the marks that
// structure an address list or quote within one (RFC 5322
// §3.2.3): , ; : < > " ( ) [ ] \
//
// So a mailbox written as one line is one line, and a To
// line that holds it holds one address. A quoted local
// part ("ann lee"@example.com) and a domain literal
// (ann@[127.0.0.1]) are refused on purpose: each needs a
// mark this shape forbids. No dot is required in the
// domain: walk@localhost is a mailbox.
//
// The write gates judge it: the PII PUT, the members
// statement, the invitation, forgot password, and
// FA_MAIL_FROM. A stored address is never judged again.

// The longest address a mail path carries (RFC 5321
// §4.5.3.1.3, a 256-octet path less its brackets).
export const MAX_MAILBOX_LENGTH = 254;

const MAILBOX =
    /^[^\s\p{Cc}@,;:<>"()\[\]\\]+@[^\s\p{Cc}@,;:<>"()\[\]\\]+$/u;

export function isMailbox(value: string): boolean {
    return value.length <= MAX_MAILBOX_LENGTH && MAILBOX.test(value);
}

// An address as the product stores and compares it:
// trimmed and lowercased (account matching, not RFC 5321
// transport).
export function normalizedEmail(raw: string): string {
    return raw.trim().toLowerCase();
}

// A write gate's refusal of an address. It repeats nothing
// of the address.
export const ADDRESS_MALFORMED = 'email is not a mailbox address';
