// The profile beside a membership: what one organization
// says about the person in one seat. It is the
// organization's document, read, written, and removed by an
// organization admin alone (isPermitted names its path),
// and it outlives the seat's removal and the removal of
// the identity's PII. Stored at
// (`/invitations/<membership-name>/`, `profile`).

import { EntityNotFoundError } from './db.ts';
import { deriveIdentityKindsOf } from
    './derive-identity-spine.ts';
import { param } from './document-family.ts';
import { wholeHeadSelection } from './head-reads.ts';
import {
    membershipOfHead,
    MEMBERSHIPS_PATH,
} from './memberships.ts';
import {
    attemptFor,
    membershipProfilePathOf,
    PROFILE_DOCUMENT_NAME,
    runWrite,
    type MessagePair,
} from './message-pair.ts';
import type {
    DeleteHandler,
    PutHandler,
    SelectHandler,
} from './routes.ts';
import {
    ApiError,
    HTTP_CONFLICT,
} from '../shared/http-errors.ts';
import { parsedMembershipName } from
    '../shared/membership-name.ts';
import type { InvitationState } from '../shared/types.ts';

// The table a profile's 404 and 410 name.
export const MEMBERSHIP_PROFILE_TABLE = 'membership_profile';

export const SERVICE_SEAT_PROFILE_REFUSAL =
    'a profile is for a human seat; an AI or a service'
    + ' member has its own document';

export function unacceptedProfileRefusal(
    state: InvitationState,
): string {
    return 'a profile is written for an accepted'
        + ' membership; this one is ' + state;
}

// The gate forms the pair of every wired write. Its absence
// is a wiring fault, never a write to skip.
function requirePair(
    messagePair: MessagePair | undefined,
): MessagePair {
    if (messagePair === undefined) {
        throw new Error('a wired route formed no pair');
    }
    return messagePair;
}

// GET …/invitations/:membership-id/profile. The profile
// alone answers: a seat since removed still has its own.
export const selectMembershipProfile: SelectHandler = async (
    db, params,
) => {
    const name = param(params, 1);
    const head = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(name), PROFILE_DOCUMENT_NAME,
    );
    if (head === null) {
        throw new EntityNotFoundError(
            MEMBERSHIP_PROFILE_TABLE, name,
        );
    }
    return wholeHeadSelection(
        head, 'stateless', MEMBERSHIP_PROFILE_TABLE, name,
    );
};

// PUT …/invitations/:membership-id/profile. A profile is
// written for an accepted human seat. The seat is read
// before its identity's kind, in one transaction: a seat
// lands in the same commit as its identity's document, so a
// service member landing between the two reads is never
// read as a person. The write takes no roster lock: a
// profile that lands as its seat is removed is one that
// outlived its seat, which a profile may.
export const putMembershipProfile: PutHandler = async (
    db, params, _payload, _actor, messagePair,
) => {
    const pair = requirePair(messagePair);
    const name = param(params, 1);
    const parsed = parsedMembershipName(name);
    if (parsed === undefined) {
        throw new Error(
            'membership-id reached a handler unparsed',
        );
    }
    const { identityId } = parsed;
    const { head, kinds } = await db.readTransaction(
        async (view) => {
            const head = await view.messagePairs.getHeadPair(
                MEMBERSHIPS_PATH, name,
            );
            return {
                head,
                kinds: await deriveIdentityKindsOf(
                    view, new Set([identityId]),
                ),
            };
        },
    );
    if (head === null) {
        throw new EntityNotFoundError('invitations', name);
    }
    const { state } = membershipOfHead(head);
    if (state !== 'accepted') {
        throw new ApiError(
            unacceptedProfileRefusal(state), HTTP_CONFLICT,
        );
    }
    const kind = kinds.get(identityId);
    if (kind === undefined) {
        throw new Error(
            'no identity document for ' + identityId,
        );
    }
    if (kind === 'service') {
        throw new ApiError(
            SERVICE_SEAT_PROFILE_REFUSAL, HTTP_CONFLICT,
        );
    }
    await runWrite(db, attemptFor([pair]), [pair]);
};

// DELETE …/invitations/:membership-id/profile. The gate's
// DELETE table has answered a profile never written and
// one already removed, so this lands the tombstone over a
// live one. It asks nothing of the seat: an organization
// removes a former member's profile.
export const deleteMembershipProfile: DeleteHandler = async (
    db, _params, _actor, messagePair,
) => {
    const pair = requirePair(messagePair);
    await runWrite(db, attemptFor([pair]), [pair]);
};
