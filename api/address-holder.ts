import type { DbAdapter } from './db.ts';
import { bodyOf } from './derive-documents.ts';
import {
    deriveIdentityPiiRows,
    deriveUnwrittenPersonIds,
    holderOf,
} from './derive-identity-spine.ts';
import { identityMembershipHeads } from './memberships.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from './message-pair.ts';
import type { Id } from '../shared/types.ts';
import { validateMemberPiiEntity } from './validators.ts';

// Who holds an address a door may give a person: the identity
// whose live identity PII holds it, or else a person whose
// identity PII was never written whose seats' member PII hold
// it. Every door that gives a person an address asks this, and
// nothing else.

export type AddressHolder = {
    readonly id: Id;
    readonly source: 'identity-pii' | 'member-pii';
};

function twoAddressFault(identityId: Id): Error {
    return new Error(
        'identity ' + identityId + ' holds member PII of two addresses',
    );
}

// The holder of `email`, in one readonly transaction; under
// the hold the view's transaction re-enters the open one.
// Live identity PII answers first, the first in id order as
// sign-in matches. Else the people with no identity PII, in id
// order: the first whose seats hold `email` answers, and throws
// the store's fault where their seats hold another address too.
// A person whose seats do not hold `email` is passed over, even
// one so faulted: a request that names neither that person nor
// either of their addresses does not depend on that row, so it
// is answered as if the row were not there.
export async function addressHolderOf(
    db: DbAdapter,
    email: string,
): Promise<AddressHolder | undefined> {
    return db.readTransaction(
        async (view): Promise<AddressHolder | undefined> => {
            const pii = holderOf(await deriveIdentityPiiRows(view), email);
            if (pii !== undefined) {
                return { id: pii.id, source: 'identity-pii' };
            }
            for (const id of await deriveUnwrittenPersonIds(view)) {
                const addresses = await memberPiiAddressesOf(view, id);
                if (!addresses.includes(email)) continue;
                if (addresses.length > 1) throw twoAddressFault(id);
                return { id, source: 'member-pii' };
            }
            return undefined;
        },
    );
}

// The distinct addresses the member PII of the identity's
// seats hold, in every seat state, ascending: each seat's
// member PII head where it is a PUT whose `email` is not '';
// a tombstone or an empty address holds none. Under a person
// with no identity PII every member PII is one an invitation
// wrote, since no member PII door lands on a pending seat, an
// organization admin's lands on no declined or revoked one,
// and their own door, like accepting a seat, needs a password,
// so all hold the one address.
// The seats and their member PII are read in one readonly
// transaction; under a caller's view it re-enters the open
// one.
export async function memberPiiAddressesOf(
    db: DbAdapter,
    identityId: Id,
): Promise<string[]> {
    return db.readTransaction(async (view): Promise<string[]> => {
        const seats = await identityMembershipHeads(
            view, identityId, { kind: 'every' },
        );
        const addresses = new Set<string>();
        for (const seat of seats) {
            const head = await view.messagePairs.getHeadPair(
                membershipProfilePathOf(seat.name), PII_DOCUMENT_NAME,
            );
            if (head === null || head.method !== 'PUT') continue;
            const { email } = validateMemberPiiEntity(
                bodyOf(head.response),
            );
            if (email !== '') addresses.add(email);
        }
        return [...addresses].sort();
    });
}

// The one address the identity's seats hold: none undefined,
// one that address, and more the store's fault.
export async function memberPiiAddressOf(
    db: DbAdapter,
    identityId: Id,
): Promise<string | undefined> {
    const addresses = await memberPiiAddressesOf(db, identityId);
    if (addresses.length > 1) throw twoAddressFault(identityId);
    return addresses[0];
}
