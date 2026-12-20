// A seat's member PII: what one organization's members read
// of the person in that seat, its name, email, phone, and
// bio. Stored at (`/invitations/<membership-name>/`, `pii`),
// beside the seat's profile.

import { type DbAdapter, EntityNotFoundError } from './db.ts';
import { backedWrite } from './db-backed.ts';
import { deriveIdentityKindsOf } from
    './derive-identity-spine.ts';
import { param } from './document-family.ts';
import { wholeHeadSelection } from './head-reads.ts';
import { visibleHead } from './invitations-domain.ts';
import { memberPiiServes } from './membership-gate.ts';
import {
    membershipOfHead,
    MEMBERSHIPS_PATH,
} from './memberships.ts';
import {
    attemptFor,
    type MessagePair,
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    requirePair,
    runWrite,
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

// The table a member PII's 404 and 410 name.
export const MEMBER_PII_TABLE = 'member_pii';

export const SERVICE_SEAT_MEMBER_PII_REFUSAL =
    'member PII is for a human seat; an AI or a service'
    + ' member has its own document';

export function unacceptedMemberPiiRefusal(
    state: InvitationState,
): string {
    return 'member PII is written for an accepted'
        + ' membership; this one is ' + state;
}

export function unremovableMemberPiiRefusal(
    state: InvitationState,
): string {
    return 'an organization admin removes the member PII of an'
        + ' accepted or a removed membership; this one is '
        + state;
}

export const PENDING_MEMBER_PII_REFUSAL =
    'member PII stays as its invitation wrote it while the'
    + ' membership is pending';

// GET …/invitations/:membership-id/pii, on the organization's
// door. The seat first: one the reader may not see is the
// 404 it answers, and its document is never read. A
// document the reader may not be served is the 404 a
// pending seat answers.
export const selectMemberPiiOnOrganizationNest: SelectHandler =
    async (db, params, _actor, _organization, roles) => {
        const name = param(params, 1);
        await visibleHead(db, name, roles, 'organization');
        const head = await db.messagePairs.getHeadPair(
            membershipProfilePathOf(name), PII_DOCUMENT_NAME,
        );
        if (head === null) {
            throw new EntityNotFoundError(MEMBER_PII_TABLE, name);
        }
        if (!memberPiiServes(head, roles.includes('admin'))) {
            throw new EntityNotFoundError('invitations', name);
        }
        return wholeHeadSelection(
            head, 'stateless', MEMBER_PII_TABLE, name,
        );
    };

// GET …/invitations/:membership-id/pii, on the person's own
// door. The document alone, in every seat state: the person
// reads what each organization shows of them, and nothing of
// the seat is read.
export const selectMemberPiiOnIdentityNest: SelectHandler =
    async (db, params) => {
        const name = param(params, 1);
        const head = await db.messagePairs.getHeadPair(
            membershipProfilePathOf(name), PII_DOCUMENT_NAME,
        );
        if (head === null) {
            throw new EntityNotFoundError(MEMBER_PII_TABLE, name);
        }
        return wholeHeadSelection(
            head, 'stateless', MEMBER_PII_TABLE, name,
        );
    };

// One member PII write and the seat it is judged on.
type MemberPiiWrite = {
    // The membership id, both halves.
    readonly name: string;
    // The seat states that take the write.
    readonly takes: ReadonlySet<InvitationState>;
    // The 409 for a state that does not.
    readonly refusalOf: (state: InvitationState) => string;
    // A PUT reads its identity's kind under the hold.
    readonly judgesKind: boolean;
    // The pair the gate formed, run as it stands.
    readonly pair: MessagePair;
};

// A member PII may not land on a pending seat, where a
// profile may outlive its seat, so this write holds its
// organization and the profile's PUT takes no hold. The
// hold comes first in the transaction: a seat move lands
// before it or after the commit, never between the read
// that judges the write and the write. The seat's read
// before the transaction decides only whether one opens;
// the read under the hold is the one judged. A seat lands
// in the same commit as its identity's document, so a
// service member is never read as a person.
async function writeMemberPiiUnderHold(
    db: DbAdapter,
    write: MemberPiiWrite,
): Promise<void> {
    const { name, pair } = write;
    const parsed = parsedMembershipName(name);
    if (parsed === undefined) {
        throw new Error(
            'membership-id reached a handler unparsed',
        );
    }
    const { organizationId, identityId } = parsed;
    const seat = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    if (seat === null) {
        if (pair.method === 'PUT') {
            throw new EntityNotFoundError('invitations', name);
        }
        throw new Error('a live member PII names no seat: ' + name);
    }
    const backed = backedWrite(db);
    await backed.backend.transaction('readwrite', async (tx) => {
        await tx.holdOrganization(organizationId);
        const view = backed.clientOn(tx);
        const head = await view.messagePairs.getHeadPair(
            MEMBERSHIPS_PATH, name,
        );
        if (head === null) {
            throw new Error(
                'a seat stood before its member PII write and'
                + ' not under the hold: ' + name,
            );
        }
        const kinds = write.judgesKind
            ? await deriveIdentityKindsOf(
                view, new Set([identityId]),
            )
            : undefined;
        const { state } = membershipOfHead(head);
        if (!write.takes.has(state)) {
            throw new ApiError(write.refusalOf(state), HTTP_CONFLICT);
        }
        if (kinds !== undefined) {
            const kind = kinds.get(identityId);
            if (kind === undefined) {
                throw new Error(
                    'no identity document for ' + identityId,
                );
            }
            if (kind === 'service') {
                throw new ApiError(
                    SERVICE_SEAT_MEMBER_PII_REFUSAL, HTTP_CONFLICT,
                );
            }
        }
        await runWrite(view, attemptFor([pair]), [pair]);
    });
}

// PUT …/invitations/:membership-id/pii. A member PII is
// written for an accepted human seat, under the hold.
export const putMemberPii: PutHandler = async (
    db, params, _payload, _actor, messagePair,
) => {
    await writeMemberPiiUnderHold(db, {
        name: param(params, 1),
        takes: new Set(['accepted']),
        refusalOf: unacceptedMemberPiiRefusal,
        judgesKind: true,
        pair: requirePair(messagePair),
    });
};

// DELETE …/invitations/:membership-id/pii, on the
// organization's door. The gate's DELETE table has answered
// a document never written and one already removed, so a
// live one stands, and a seat beside it. It lands under the
// hold on an accepted or a removed seat.
export const deleteMemberPiiOnOrganizationNest: DeleteHandler =
    async (db, params, _actor, messagePair) => {
        await writeMemberPiiUnderHold(db, {
            name: param(params, 1),
            takes: new Set(['accepted', 'removed']),
            refusalOf: unremovableMemberPiiRefusal,
            judgesKind: false,
            pair: requirePair(messagePair),
        });
    };

// DELETE …/invitations/:membership-id/pii, on the person's
// own door. The gate's DELETE table has answered as it does
// on the organization's door. It lands under the hold in
// every seat state but pending, whose document is the
// invitation's until the invitation is answered.
export const deleteMemberPiiOnIdentityNest: DeleteHandler =
    async (db, params, _actor, messagePair) => {
        await writeMemberPiiUnderHold(db, {
            name: param(params, 1),
            takes: new Set([
                'accepted', 'declined', 'revoked', 'removed',
            ]),
            refusalOf: () => PENDING_MEMBER_PII_REFUSAL,
            judgesKind: false,
            pair: requirePair(messagePair),
        });
    };
