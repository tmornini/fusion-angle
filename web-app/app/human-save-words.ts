import type { HumanMember } from '../../shared/types.ts';
import type { HumanMemberDraft } from '../../client/index.ts';
import {
    HTTP_FORBIDDEN,
    HTTP_GONE,
    HTTP_INTERNAL_ERROR,
    HTTP_NOT_FOUND,
    HTTP_PRECONDITION_FAILED,
    RequestError,
} from '../../shared/http-errors.ts';

// A person's form saves as two documents: the profile this
// organization keeps, then the contact details every
// organization shares. One can land without the other.

type Patch = Omit<HumanMemberDraft, 'team_dimensions' | 'email'>;

const PROFILE_FIELDS = ['title', 'department', 'strengths'] as const;
const CONTACT_FIELDS = ['name', 'phone', 'bio'] as const;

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
        name: pii.deleted ? '' : pii.name,
        phone: pii.deleted ? '' : pii.phone,
        bio: pii.deleted ? '' : pii.bio,
    };
    const changed = (field: keyof Patch): boolean =>
        String(patch[field]) !== String(held[field]);
    return {
        profile: PROFILE_FIELDS.filter(changed),
        contact: CONTACT_FIELDS.filter(changed),
    };
}

// Whether the server refused the write, which did not land
// then. With no answer, or a server failure, perhaps after it
// stored the write, the outcome is unknown.
function isRefusal(err: unknown): err is RequestError {
    return err instanceof RequestError
        && err.status < HTTP_INTERNAL_ERROR;
}

// A 412 claims nothing of what is stored: the write it
// refused may be a retry of one whose answer was lost.
const SEE_STORED = 'Cancel to see what is stored, then edit again.';

// Why a write was refused, and what helps: a second try only
// where one may land.
function whyRefused(err: RequestError, what: string): string {
    switch (err.status) {
        case HTTP_FORBIDDEN:
            return `You may not change ${what}.`;
        case HTTP_NOT_FOUND:
        case HTTP_GONE:
            return 'It is no longer there.';
        default:
            return 'Try again.';
    }
}

// What a save came to whose profile failed: the contact
// details were never sent.
export function profileFailedWords(err: unknown): string {
    if (!isRefusal(err)) {
        return 'The changes might not have been saved. Try again.';
    }
    if (err.status === HTTP_PRECONDITION_FAILED) {
        return `This member changed since you opened it. ${SEE_STORED}`;
    }
    return `Nothing was saved. ${whyRefused(err, 'this member')}`;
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
    if (!isRefusal(err)) {
        return `${saved}Might not have been saved: ${contact}.`
            + ' Try again.';
    }
    if (err.status === HTTP_PRECONDITION_FAILED) {
        return `${saved}This person's contact details changed`
            + ` since you opened them. ${SEE_STORED}`;
    }
    return `${saved}Not saved: ${contact}. ${
        whyRefused(err, 'this person\'s contact details')}`;
}
