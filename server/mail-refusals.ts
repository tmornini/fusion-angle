// What boot says when it refuses its mail env. Each names
// the variable and its rule, never its value, so boot may
// print it whole. A leaf but for the vendor's name, which
// the adapter alone holds, imported by both sides:
// postgres-gate.ts allows these and mail-env.ts throws
// them, and mail-env.ts already imports postgres-gate.ts.

import { MAIL_VENDOR_NAME } from './mail-provider.ts';

// Every form FA_MAIL_TRANSPORT takes, the vendor by name,
// so each transport refusal tells the operator what to set.
const ACCEPTED_TRANSPORTS = 'provider:' + MAIL_VENDOR_NAME
    + ' or outbox:<absolute directory>';

export const MAIL_TRANSPORT_MALFORMED =
    'FA_MAIL_TRANSPORT must be ' + ACCEPTED_TRANSPORTS;
export const MAIL_VENDOR_MISSING =
    'FA_MAIL_TRANSPORT names a provider and no vendor: it must'
    + ' be ' + ACCEPTED_TRANSPORTS;
export const MAIL_VENDOR_UNKNOWN =
    'FA_MAIL_TRANSPORT names a vendor this build does not'
    + ' know: it must be ' + ACCEPTED_TRANSPORTS;
export const MAIL_API_KEY_REFUSED =
    'FA_MAIL_API_KEY is refused with an outbox transport';
// An outbox sends on no stream, so a stream beside one is
// refused as the key is.
export const MAIL_STREAM_SIGN_UP_REFUSED =
    'FA_MAIL_STREAM_SIGN_UP is refused with an outbox transport';
export const MAIL_STREAM_INVITATION_REFUSED =
    'FA_MAIL_STREAM_INVITATION is refused with an outbox'
    + ' transport';
export const MAIL_STREAM_PASSWORD_RESET_REFUSED =
    'FA_MAIL_STREAM_PASSWORD_RESET is refused with an outbox'
    + ' transport';
// requiredEnvBy's words for a name it never reads: boot
// passes them as it passes every missing name.
export const MAIL_API_KEY_MISSING =
    'missing required env FA_MAIL_API_KEY';
export const MAIL_API_KEY_MALFORMED =
    'FA_MAIL_API_KEY cannot ride a header: it must be'
    + ' printable ASCII, with no line break or control'
    + ' character within it';
export const MAIL_FROM_MALFORMED =
    'FA_MAIL_FROM must be an address';
export const PUBLIC_ORIGIN_MALFORMED =
    'FA_PUBLIC_ORIGIN must be https://<host>, or http:// on'
    + ' a loopback host, with no path, query, or fragment';
export const OUTBOX_NOT_WRITABLE =
    'the FA_MAIL_TRANSPORT outbox directory is not writable';
// One refusal for everything boot must prove of the
// directory before it trusts it with a live link. The
// operator's remedy is the same act in each case, and a
// message per case would only tell apart faults of a path
// no line names.
export const OUTBOX_NOT_PRIVATE =
    'the FA_MAIL_TRANSPORT outbox is not proven private: it'
    + ' must be a directory, not a symbolic link, that only'
    + ' its owner can list';
