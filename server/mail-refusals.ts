// What boot says when it refuses its mail env. Each names
// the variable and its rule, never its value, so boot may
// print it whole. A leaf, imported by both sides:
// postgres-gate.ts allows these and mail-env.ts throws
// them, and mail-env.ts already imports postgres-gate.ts.

export const MAIL_TRANSPORT_MALFORMED =
    'FA_MAIL_TRANSPORT must be provider or'
    + ' outbox:<absolute directory>';
export const MAIL_API_KEY_REFUSED =
    'FA_MAIL_API_KEY is refused with an outbox transport';
// requiredEnvBy's words for a name it never reads: boot
// passes them as it passes every missing name.
export const MAIL_API_KEY_MISSING =
    'missing required env FA_MAIL_API_KEY';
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
export const NO_PROVIDER_ADAPTER =
    'this build has no mail provider adapter';
