import type { HumanMember } from '../../shared/types.ts';
import type { HumanMemberDraft } from '../../client/index.ts';
import { refusalSentenceOf } from './error-helpers.ts';
import {
    HTTP_BAD_REQUEST,
    HTTP_FORBIDDEN,
    HTTP_GONE,
    HTTP_INTERNAL_ERROR,
    HTTP_NOT_FOUND,
    HTTP_PRECONDITION_FAILED,
    HTTP_TOO_MANY_REQUESTS,
    RequestError,
} from '../../shared/http-errors.ts';

// A person's form saves as two documents: the profile this
// organization keeps, then the contact details of the
// seat's member PII, which this organization's members
// read. One can land without the other.

type Patch = HumanMemberDraft;

const PROFILE_FIELDS = ['title', 'department', 'strengths'] as const;
const CONTACT_FIELDS = ['name', 'email', 'phone', 'bio'] as const;

// The fields of each document that a save changes, by the
// name the form gives them.
export type ChangedFields = {
    readonly profile: readonly string[];
    readonly contact: readonly string[];
};

// A member with no profile, or whose details were removed,
// is held as blank, which is how the form shows them.
export function changedFields(
    patch: Patch, member: HumanMember,
): ChangedFields {
    const profile = member.profile();
    const pii = member.pii();
    const held: Readonly<
        Record<keyof Patch, string | readonly string[]>
    > = {
        title: profile.present ? profile.title : '',
        department: profile.present ? profile.department : '',
        strengths: profile.present ? profile.strengths : [],
        name: pii.present ? pii.name : '',
        email: pii.present ? pii.email : '',
        phone: pii.present ? pii.phone : '',
        bio: pii.present ? pii.bio : '',
    };
    const changed = (field: keyof Patch): boolean =>
        String(patch[field]) !== String(held[field]);
    return {
        profile: PROFILE_FIELDS.filter(changed),
        contact: CONTACT_FIELDS.filter(changed),
    };
}

// A 412 claims nothing of what is stored: the write it
// refused may be a retry of one whose answer was lost.
const SEE_STORED = 'Cancel to see what is stored, then edit again.';

function isChanged(err: unknown): boolean {
    return err instanceof RequestError
        && err.status === HTTP_PRECONDITION_FAILED;
}

const TRY_AGAIN = 'Try again.';

// Why the server refused the write, which did not land then,
// and what helps: a second try only where one may land. A
// 400 is the server's to explain, a name the rule refuses
// among them. A 429 is too where it gives a reason, which
// says when a try may land: a spent day's budget, tomorrow.
// Undefined where the outcome is unknown: no answer, a
// server failure perhaps after it stored the write, or a 400
// that explains nothing.
function whyRefused(err: unknown, what: string): string | undefined {
    if (
        !(err instanceof RequestError)
        || err.status >= HTTP_INTERNAL_ERROR
    ) {
        return undefined;
    }
    switch (err.status) {
        case HTTP_BAD_REQUEST:
            return refusalSentenceOf(err);
        case HTTP_TOO_MANY_REQUESTS:
            return refusalSentenceOf(err) ?? TRY_AGAIN;
        case HTTP_FORBIDDEN:
            return `You may not change ${what}.`;
        case HTTP_NOT_FOUND:
        case HTTP_GONE:
            return 'It is no longer there.';
        default:
            return TRY_AGAIN;
    }
}

// What a save came to whose profile failed: the contact
// details were never sent.
export function profileFailedWords(err: unknown): string {
    if (isChanged(err)) {
        return `This member changed since you opened it. ${SEE_STORED}`;
    }
    const why = whyRefused(err, 'this member');
    return why === undefined
        ? 'The changes might not have been saved. Try again.'
        : `Nothing was saved. ${why}`;
}

// What a save came to whose contact details failed: the
// profile had landed.
export function contactFailedWords(
    fields: ChangedFields, err: unknown,
): string {
    const saved = fields.profile.length === 0
        ? ''
        : `Saved: ${fields.profile.join(', ')}. `;
    const contact = fields.contact.join(', ');
    if (isChanged(err)) {
        return `${saved}This person's contact details changed`
            + ` since you opened them. ${SEE_STORED}`;
    }
    const why = whyRefused(err, 'this person\'s contact details');
    return why === undefined
        ? `${saved}Might not have been saved: ${contact}. Try again.`
        : `${saved}Not saved: ${contact}. ${why}`;
}
