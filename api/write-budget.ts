// What may be added to the ledger in a UTC day, counted where
// every write passes. The ledger only appends, so what a
// stranger stores is kept for good. Held in memory, as the
// mail counters are: a restart forgets the day.
//
// Three counts, each emptied at midnight UTC: an
// organization's, the requester's writes in its organizations,
// and the requester's sign-ins. A statement's whole cost is
// added to each of its counts before it runs, and what did not
// land is given back after, so a burst passes a mark by no
// more than the one statement that crosses it. Only a
// request's first statement can be refused, and only by a
// count already spent, never by its own size; a later one is
// charged and lands, so a request never stops halfway.

import {
    notificationEventFromWire,
} from '../shared/notifications.ts';
import type {
    StatementAnswer,
    StatementBind,
} from '../shared/ledger-statement.ts';
import {
    type Id,
    MS_PER_DAY,
    MS_PER_SECOND,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import type { StorageBackend, Tx } from './db.ts';
import { bodyOf } from './derive-documents.ts';
import { isYoungOrganization } from './derive-organizations.ts';
import {
    DELIVERIES_SEGMENT,
    membershipOfHead,
    MEMBERSHIPS_PATH,
} from './memberships.ts';
import { PASSWORD_TICKETS_PATH } from './password-tickets.ts';
import { tokensPrefixFor } from './derive-identity-tokens.ts';

export type WriteBudget = {
    readonly rows: number;
    readonly bytes: number;
};

const MEBIBYTE = 1024 * 1024;

// An organization past its first days.
export const ORGANIZATION_WRITE_BUDGET: WriteBudget = {
    rows: 100_000, bytes: 256 * MEBIBYTE,
};
// A young organization, what one identity writes in all its
// organizations, and what one identity's sign-ins write.
export const SMALL_WRITE_BUDGET: WriteBudget = {
    rows: 10_000, bytes: 32 * MEBIBYTE,
};
export const WRITE_BUDGET_SPENT =
    'too much was written today, try again tomorrow';
export const WRITE_BUDGET_LOGGED = 'write budget spent';

// The API answers it 429, with Retry-After.
export class WriteBudgetSpentError extends Error {
    readonly retryAfterSeconds: number;

    constructor(retryAfterSeconds: number) {
        super(WRITE_BUDGET_SPENT);
        this.name = 'WriteBudgetSpentError';
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

// One count a statement adds to. A spent one refuses the
// statement, unless it only charges it.
type Account = {
    readonly key: string;
    readonly budget: WriteBudget;
    readonly refuses: boolean;
};

const IDENTITIES_PATH = '/identities/';

// A row that decides who belongs, or that a person's own
// account holds: a membership, a credential, a revocation,
// PII, the ticket an invitation mails. An organization's
// spent budget does not refuse a person's statement of these
// alone, so whoever spent it can still be removed, and an
// invitation answers alike whether its invitee holds a
// password or needs a ticket. The requester's own count still
// refuses it.
function keepsTheRoster(row: StatementBind): boolean {
    return row.path.startsWith(MEMBERSHIPS_PATH)
        || row.path.startsWith(IDENTITIES_PATH)
        || row.path === PASSWORD_TICKETS_PATH;
}

// A row the server forms keeps no request of the caller's.
function formedHere(row: StatementBind): boolean {
    return row.request.length === 0;
}

function spendsATicket(row: StatementBind): boolean {
    return row.method === 'DELETE'
        && row.path === PASSWORD_TICKETS_PATH;
}

function mintsATicket(row: StatementBind): boolean {
    return row.method === 'PUT' && formedHere(row)
        && row.path === PASSWORD_TICKETS_PATH;
}

function recordsADelivery(row: StatementBind): boolean {
    return row.path.startsWith(MEMBERSHIPS_PATH)
        && row.path.endsWith('/' + DELIVERIES_SEGMENT + '/');
}

// A statement no count refuses, because something its
// requester cannot mint already bounds it, and a refusal
// would harm the person it protects:
// - a ticket spend, by the mail that carried the ticket,
//   since every ticket is mailed and each ticket mail has its
//   cap in api/mail.ts: FORGOT_MAIL_LIMIT for forgot
//   password, INVITATION_MAIL_LIMIT and RESEND_MAIL_LIMIT for
//   an invitation, within the organization's day of
//   invitation mail; so a thief who spent a person's sign-ins
//   cannot stop their reset by mail;
// - a reuse revocation, every row a formed PUT at the
//   requester's own tokens, by the tokens ever issued, each
//   revoked once, so a stale refresh token always ends its
//   chain (an issued row minted with no request has that
//   shape too, and no route forms one);
// - a delivery record, by the invitation mail caps, since a
//   Resend's mail goes before its statement and a refusal
//   there would answer 429 for a mail already sent;
// - a ticket minted alone, a Resend's first statement, by the
//   same caps, so both shapes of a Resend answer alike.
// Each is still charged.
function happensOnce(
    rows: readonly StatementBind[],
    requester: Id,
): boolean {
    const tokens = tokensPrefixFor(requester);
    return rows.some(spendsATicket)
        || rows.every((row) => formedHere(row)
            && row.method === 'PUT' && row.path === tokens)
        || rows.some(recordsADelivery)
        || rows.every(mintsATicket);
}

// The first organization the statement rings. Every row of
// a statement carries one event.
function organizationRungBy(row: StatementBind): Id | undefined {
    const event = notificationEventFromWire(JSON.parse(row.notify));
    return event.kind === 'scoped'
        ? event.organizationIds[0]
        : undefined;
}

// The organization a service was made in, or undefined for a
// person. A service holds one seat for its life, and a
// removed one still mints tokens, so an ended seat still
// names the organization its rows are charged to.
async function serviceOrganizationOf(
    tx: Tx,
    identityId: Id,
): Promise<Id | undefined> {
    const identity = await tx.getHeadPair(
        IDENTITIES_PATH, identityId,
    );
    if (identity === null || identity.method !== 'PUT'
        || bodyOf(identity.response)['kind'] !== 'service') {
        return undefined;
    }
    const seats = await tx.getCollectionHeadPairsContaining(
        MEMBERSHIPS_PATH, { identity_id: identityId },
    );
    return seats.map(membershipOfHead)[0]?.organization_id;
}

// The bytes a row keeps: both messages, secrets included.
function keptBytesOf(row: StatementBind): number {
    return row.request.length
        + row.requestSecrets.length
        + row.responsePrefix.length
        + row.responseSuffix.length
        + row.responseSecrets.length;
}

// What a statement's rows keep if every one lands.
function costOf(rows: readonly StatementBind[]): WriteBudget {
    return {
        rows: rows.length,
        bytes: rows.reduce((sum, row) => sum + keptBytesOf(row), 0),
    };
}

function notInsertedBy(
    rows: readonly StatementBind[],
    answers: readonly StatementAnswer[],
): WriteBudget {
    return costOf(rows.filter((_, i) => !answers[i]!.inserted));
}

const NOTHING_SPENT: WriteBudget = { rows: 0, bytes: 0 };
const ORGANIZATION = 'organization ';
const WRITES_OF = 'writes of ';
const SIGN_INS_OF = 'sign-ins of ';

// What is counted and looked up for one UTC day, and
// forgotten at its end. An organization's budget is fixed by
// its age at its first write of the day.
class Day {
    readonly number: number;
    readonly spentBy = new Map<string, WriteBudget>();
    readonly budgets = new Map<Id, WriteBudget>();
    readonly employers = new Map<Id, Id | undefined>();
    // Whose sign-ins a reset by mail has emptied today.
    readonly recovered = new Set<Id>();

    constructor(number: number) {
        this.number = number;
    }

    // The whole seconds from `at` to the day's end, when
    // every count empties.
    secondsLeftAt(at: number): number {
        return Math.ceil(
            ((this.number + 1) * MS_PER_DAY - at) / MS_PER_SECOND,
        );
    }

    spent(account: Account): boolean {
        const { rows, bytes } = this.spentIn(account);
        return rows >= account.budget.rows
            || bytes >= account.budget.bytes;
    }

    spentIn(account: Account): WriteBudget {
        return this.spentBy.get(account.key) ?? NOTHING_SPENT;
    }

    charge(account: Account, cost: WriteBudget): void {
        const { rows, bytes } = this.spentIn(account);
        this.spentBy.set(account.key, {
            rows: rows + cost.rows, bytes: bytes + cost.bytes,
        });
    }

    // Never below nothing: a statement in flight when its
    // count is emptied gives back less than it reserved.
    refund(account: Account, cost: WriteBudget): void {
        const { rows, bytes } = this.spentIn(account);
        this.spentBy.set(account.key, {
            rows: Math.max(0, rows - cost.rows),
            bytes: Math.max(0, bytes - cost.bytes),
        });
    }

    // A reset by mail empties a spent sign-in count, once a
    // day for each identity. A count not yet spent is left as
    // it is, so an ordinary reset keeps the day's one.
    forgive(identityId: Id): void {
        const key = SIGN_INS_OF + identityId;
        const spent = this.spent({
            key, budget: SMALL_WRITE_BUDGET, refuses: true,
        });
        if (!spent || this.recovered.has(identityId)) return;
        this.recovered.add(identityId);
        this.spentBy.delete(key);
    }
}

async function organizationAccount(
    tx: Tx, day: Day, organizationId: Id, refuses: boolean, at: number,
): Promise<Account> {
    const known = day.budgets.get(organizationId);
    const budget = known
        ?? (await isYoungOrganization(tx, organizationId, at)
            ? SMALL_WRITE_BUDGET
            : ORGANIZATION_WRITE_BUDGET);
    day.budgets.set(organizationId, budget);
    return { key: ORGANIZATION + organizationId, budget, refuses };
}

// Whom a statement is charged to, each count refusing it
// when spent:
// - a service: the organization it was made in, whatever it
//   writes, and its own writes or sign-ins, so one service
//   cannot spend its organization's day by signing in, and
//   its own rows wait for that organization;
// - a person, a statement that rings an organization: that
//   organization, which does not refuse a statement wholly of
//   the roster, and the person's writes;
// - a person, a statement that rings none, as a sign-in, a
//   refresh, an account write with no organization in the
//   token, or a Resend's ticket: the person's sign-ins.
// The system identity authors what an anonymous door writes,
// so it is charged to no one: a budget there would turn that
// door off for everybody. Whether an identity is a service is
// read once a day.
async function accountsOf(
    tx: Tx, day: Day, rows: readonly StatementBind[], at: number,
): Promise<readonly Account[]> {
    const first = rows[0];
    if (first === undefined
        || first.requesterIdentityId === SYSTEM_MEMBER_ID) {
        return [];
    }
    const requester = first.requesterIdentityId;
    const rung = organizationRungBy(first);
    const own: Account = {
        key: (rung === undefined ? SIGN_INS_OF : WRITES_OF) + requester,
        budget: SMALL_WRITE_BUDGET,
        refuses: true,
    };
    if (!day.employers.has(requester)) {
        day.employers.set(
            requester, await serviceOrganizationOf(tx, requester),
        );
    }
    const employer = day.employers.get(requester);
    if (employer !== undefined) {
        return [
            await organizationAccount(tx, day, employer, true, at),
            own,
        ];
    }
    if (rung === undefined) return [own];
    return [
        await organizationAccount(
            tx, day, rung, !rows.every(keepsTheRoster), at,
        ),
        own,
    ];
}

// `inner` for each request, counting each statement against
// the UTC day of the request's own stamp. The first statement
// is refused when one of its counts is already spent, unless
// it happens once; then its whole cost is reserved, with no
// await between the look and the charge, and what did not
// land is given back, all of it when the statement throws.
// Later statements of the request are charged and never
// refused. A ticket spend that lands empties its requester's
// spent sign-ins, once a day.
//
// A stamp of a later day starts that day. A stamp one day
// behind the day held is counted in it, so a request that
// straddles midnight cannot empty every count. A stamp two
// days or more behind starts its own day, so a clock that
// jumped ahead and came back holds no count past its day.
export function budgetedBackends(
    inner: StorageBackend,
): (requestAt: string) => StorageBackend {
    let day = new Day(-1);

    function dayOf(at: number): Day {
        const number = Math.floor(at / MS_PER_DAY);
        if (number > day.number || number < day.number - 1) {
            day = new Day(number);
        }
        return day;
    }

    return (requestAt) => {
        const at = Date.parse(requestAt);
        // Whether this request's first statement has passed.
        let decided = false;
        return {
            read: (fn) => inner.read(fn),
            transaction: (mode, fn) => inner.transaction(mode, fn),
            seedTransaction: (fn) => inner.seedTransaction(fn),
            ensureTable: () => inner.ensureTable(),
            executeLedger: async (attempt, rows, stamp, tx) => {
                const counted = dayOf(at);
                const read = (view: Tx) =>
                    accountsOf(view, counted, rows, at);
                const accounts = await (tx === undefined
                    ? inner.read(read)
                    : read(tx));
                // No await from here to the charge.
                const requester = rows[0]?.requesterIdentityId;
                const refusable = !decided
                    && requester !== undefined
                    && !happensOnce(rows, requester);
                const full = refusable
                    ? accounts.find((account) =>
                        account.refuses && counted.spent(account))
                    : undefined;
                if (full !== undefined) {
                    console.warn(WRITE_BUDGET_LOGGED, {
                        key: full.key, ...counted.spentIn(full),
                    });
                    throw new WriteBudgetSpentError(
                        counted.secondsLeftAt(at),
                    );
                }
                decided = true;
                const reserved = costOf(rows);
                for (const account of accounts) {
                    counted.charge(account, reserved);
                }
                let answers: StatementAnswer[] | undefined;
                try {
                    answers = await inner.executeLedger(
                        attempt, rows, stamp, tx,
                    );
                } finally {
                    const unused = answers === undefined
                        ? reserved
                        : notInsertedBy(rows, answers);
                    for (const account of accounts) {
                        counted.refund(account, unused);
                    }
                }
                const landed = answers;
                if (requester !== undefined && rows.some(
                    (row, i) => spendsATicket(row)
                        && landed[i]!.inserted,
                )) {
                    counted.forgive(requester);
                }
                return landed;
            },
            hasSchema: () => inner.hasSchema(),
            postSchemaCreation: () => inner.postSchemaCreation(),
            deleteSchema: () => inner.deleteSchema(),
            probe: () => inner.probe(),
        };
    };
}
