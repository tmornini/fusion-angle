import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    budgetedBackends,
    ORGANIZATION_WRITE_BUDGET,
    SMALL_WRITE_BUDGET,
    WRITE_BUDGET_LOGGED,
    WRITE_BUDGET_SPENT,
    WriteBudgetSpentError,
} from '../api/write-budget.ts';
import type {
    StorageBackend,
    Tx,
    VisiblePair,
} from '../api/db.ts';
import type {
    StatementAnswer,
    StatementBind,
} from '../shared/ledger-statement.ts';
import {
    buildResponseModel,
    storedWire,
} from '../api/message-form.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { servedMemoryDbAdapterOver } from '../api/db-memory.ts';
import type { ServedDbAdapter } from '../api/db-backed.ts';
import { handleRequest } from '../api/api.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { TEST_NOTIFICATION_LIMITS } from
    './fixtures/notification-stream.ts';
import { claimToken, organizationToken } from './token-fixtures.ts';
import {
    seedClientRegistration,
    seedIdentityCredential,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { makeAssertionSigner } from './client-assertion-fixtures.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';
import { scratchDirectories } from './fixtures/scratch-directory.ts';
import { mailOf } from '../api/mail.ts';
import { listenHttp } from '../server/http-server.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { deliveriesPathOf } from '../api/invitations-domain.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    tokenHeadsFor,
    tokensPrefixFor,
} from '../api/derive-identity-tokens.ts';
import { PASSWORD_TICKETS_PATH } from '../api/password-tickets.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import {
    putOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import {
    apiRequest,
    invitationLatched,
    refreshTokenFromSetCookie,
    withoutCredentialFields,
} from './http-fixtures.ts';
import {
    type Id,
    MS_PER_DAY,
    MS_PER_SECOND,
    nowEpochSeconds,
    nowUtc,
    resetClock,
    SECONDS_PER_HOUR,
    setClockForTest,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';

// ---- over a stand-in backend ----

const MEBIBYTE = 1024 * 1024;
const DAY = '2026-03-04';
const NEXT_DAY = '2026-03-05';
// The revocations of a chain a stale refresh token ends.
const CHAIN_LENGTH = 537;
// A stamp a year ahead of the day held, and what it writes.
const A_YEAR_AHEAD = '2027-03-04';
const FAR_AHEAD_BYTES = 40 * MEBIBYTE;

function stampOf(day: string, time: string): string {
    return day + 'T' + time + '000Z';
}

const MORNING = stampOf(DAY, '09:00:00.000');

const NOTHING_HERE =
    'the stand-in answers only the three reads the budget makes';
const STATEMENT_FAILED = 'the stand-in failed the statement';

// The ledger as the budget reads it: which organizations the
// seed made, and which identities are services and where
// they are seated. Any other organization is being signed up
// now, so it is young.
class StandIn {
    readonly established = new Set<Id>();
    readonly services = new Map<
        Id, { readonly organization: Id, readonly state: string }
    >();
    readonly reads = { ages: 0, kinds: 0, seats: 0 };
    ran = 0;
    inserts = true;
    // Statements still to fail, as a statement that throws
    // does.
    failures = 0;
    readonly backend: StorageBackend;
    #held: Promise<boolean> | undefined;
    #reach: (() => void) | undefined;

    constructor() {
        const tx = this.#tx();
        const refused = (): never => {
            throw new Error(NOTHING_HERE);
        };
        this.backend = {
            read: (fn) => fn(tx),
            transaction: (_mode, fn) => fn(tx),
            seedTransaction: refused,
            ensureTable: refused,
            executeLedger: (_attempt, rows) => {
                const held = this.#held;
                if (held !== undefined) {
                    this.#held = undefined;
                    this.#reach?.();
                    return held.then((inserted) => {
                        this.ran += 1;
                        return rows.map((row) =>
                            statementAnswerOf(row, inserted));
                    });
                }
                if (this.failures > 0) {
                    this.failures -= 1;
                    return Promise.reject(new Error(STATEMENT_FAILED));
                }
                this.ran += 1;
                return Promise.resolve(
                    rows.map((row) => statementAnswerOf(row, this.inserts)),
                );
            },
            hasSchema: refused,
            postSchemaCreation: refused,
            deleteSchema: refused,
            probe: refused,
        };
    }

    // The next statement waits, once its cost is reserved,
    // until `release` says whether its rows inserted.
    hold(): {
        readonly reached: Promise<void>,
        readonly release: (inserted: boolean) => void,
    } {
        const held = Promise.withResolvers<boolean>();
        const reached = Promise.withResolvers<void>();
        this.#held = held.promise;
        this.#reach = reached.resolve;
        return { reached: reached.promise, release: held.resolve };
    }

    #tx(): Tx {
        const refused = (): Promise<never> =>
            Promise.reject(new Error(NOTHING_HERE));
        return {
            getById: refused,
            getAll: refused,
            getCollectionPairs: refused,
            getDocumentHistory: (_path, name) => {
                this.reads.ages += 1;
                return Promise.resolve(this.established.has(name)
                    ? [pairOf(name, SYSTEM_MEMBER_ID, {})]
                    : []);
            },
            append: refused,
            getHead: refused,
            getHeadPair: (_path, name) => {
                this.reads.kinds += 1;
                return Promise.resolve(pairOf(name, name, {
                    kind: this.services.has(name)
                        ? 'service'
                        : 'person',
                }));
            },
            getCollectionHeadPairs: refused,
            getCollectionHeadPairsContaining: (_path, contains) => {
                this.reads.seats += 1;
                const identityId = contains['identity_id']!;
                const seat = this.services.get(identityId);
                return Promise.resolve(seat === undefined ? [] : [
                    pairOf(identityId, identityId, {
                        id: membershipNameOf(
                            seat.organization, identityId,
                        ),
                        organization_id: seat.organization,
                        identity_id: identityId,
                        type: 'member',
                        state: seat.state,
                        at: MORNING,
                    }),
                ]);
            },
            getCollectionHeadPairsBatch: refused,
            getCredentialSecrets: refused,
            holdOrganization: refused,
            holdIdentityCreation: refused,
        };
    }
}

function pairOf(
    name: string,
    requester: Id,
    body: Record<string, unknown>,
): VisiblePair {
    return {
        id: generateIdentifier(),
        operation_id: generateIdentifier(),
        path: '/',
        name,
        supersedes: '',
        requester_identity_id: requester,
        method: 'PUT',
        response_at: MORNING,
        request_hash: '',
        response: storedWire(buildResponseModel({
            status: 200, fields: [], body,
        })),
        response_salt: '',
        response_hash: '',
    };
}

function statementAnswerOf(
    row: StatementBind,
    inserted: boolean,
): StatementAnswer {
    return {
        id: row.id,
        path: row.path,
        name: row.name,
        method: row.method,
        outcome: inserted ? 'land' : 'matched',
        rawOutcome: inserted ? 'land' : 'matched',
        stamp: MORNING,
        response: new Uint8Array(),
        headId: null,
        headResponse: null,
        headMethod: null,
        inserted,
        supersedes: '',
        requestHashHex: '',
        requestSecretsHashHex: '',
        responseHashHex: '',
        responseSecretsHashHex: '',
        pairHashHex: '',
        requesterIdentityId: row.requesterIdentityId,
        headResponseAt: null,
        headRequesterIdentityId: null,
    };
}

// `count` rows asked for by `requester`, ringing
// `organization` (none for a sign-in), each keeping `bytes`.
function statementOf(input: {
    readonly requester: Id,
    readonly organization?: Id,
    readonly count?: number,
    readonly bytes?: number,
    readonly path?: string,
    readonly method?: string,
    // A row the server forms keeps no request; its bytes are
    // kept in the response.
    readonly formed?: boolean,
}): StatementBind[] {
    const notify = JSON.stringify({
        kind: 'scoped',
        organizationIds: input.organization === undefined
            ? []
            : [input.organization],
        identityIds: [],
    });
    const kept = new Uint8Array(input.bytes ?? 0);
    const empty = new Uint8Array();
    return Array.from({ length: input.count ?? 1 }, () => ({
        id: generateIdentifier(),
        operationId: generateIdentifier(),
        path: input.path ?? '/ideas/',
        name: generateIdentifier(),
        requesterIdentityId: input.requester,
        method: input.method ?? 'PUT',
        request: input.formed === true ? empty : kept,
        requestSalt: empty,
        requestSecrets: empty,
        responsePrefix: input.formed === true ? kept : empty,
        responseSuffix: empty,
        responseSalt: empty,
        responseSecrets: empty,
        ifMatch: null,
        notify,
    }));
}

type Writer = (
    stamp: string,
    rows: readonly StatementBind[],
) => Promise<StatementAnswer[]>;

// One request's statements, each through the backend its
// stamp made.
function requestOver(
    standIn: StandIn,
): (stamp: string) => (rows: readonly StatementBind[]) =>
    Promise<StatementAnswer[]> {
    const at = budgetedBackends(standIn.backend);
    return (stamp) => {
        const backend = at(stamp);
        return (rows) => backend.executeLedger(
            'blind', rows, undefined, undefined,
        );
    };
}

function writerOver(standIn: StandIn): Writer {
    const at = budgetedBackends(standIn.backend);
    return (stamp, rows) => at(stamp).executeLedger(
        'blind', rows, undefined, undefined,
    );
}

async function refusalOf(
    write: Promise<unknown>,
): Promise<WriteBudgetSpentError> {
    return await assertRejects(
        () => write, WriteBudgetSpentError, WRITE_BUDGET_SPENT,
    );
}

const P = generateIdentifier();
const Q = generateIdentifier();

Deno.test('the two budgets', () => {
    assertEquals(ORGANIZATION_WRITE_BUDGET, {
        rows: 100_000, bytes: 256 * MEBIBYTE,
    });
    assertEquals(SMALL_WRITE_BUDGET, {
        rows: 10_000, bytes: 32 * MEBIBYTE,
    });
});

Deno.test('a spent budget refuses the next statement before it'
    + ' runs, by rows', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const young = generateIdentifier();
    await write(MORNING, statementOf({
        requester: P, organization: young, count: 9_999,
    }));
    await write(MORNING, statementOf({
        requester: P, organization: young, count: 2,
    }));
    assertStrictEquals(standIn.ran, 2);
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: young,
        })));
    });
    assertStrictEquals(standIn.ran, 2);
    assertEquals(calls, [[WRITE_BUDGET_LOGGED, {
        key: 'organization ' + young, rows: 10_001, bytes: 0,
    }]]);
});

Deno.test('a spent budget refuses the next statement before it'
    + ' runs, by bytes', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const established = generateIdentifier();
    standIn.established.add(established);
    await write(MORNING, statementOf({
        requester: P, organization: established,
        bytes: 32 * MEBIBYTE - 1,
    }));
    await write(MORNING, statementOf({
        requester: P, organization: established, bytes: 1,
    }));
    assertStrictEquals(standIn.ran, 2);
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: established,
        })));
    });
    assertStrictEquals(standIn.ran, 2);
    assertEquals(calls, [[WRITE_BUDGET_LOGGED, {
        key: 'writes of ' + P, rows: 2, bytes: 32 * MEBIBYTE,
    }]]);
});

Deno.test('Retry-After is the seconds to midnight UTC, and the'
    + ' next day admits', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    await write(MORNING, statementOf({
        requester: P, count: SMALL_WRITE_BUDGET.rows,
    }));
    await captureConsole('warn', async () => {
        const evening = await refusalOf(write(
            stampOf(DAY, '20:00:00.000'), statementOf({
                requester: P,
            }),
        ));
        assertStrictEquals(
            evening.retryAfterSeconds, 4 * SECONDS_PER_HOUR,
        );
        const last = await refusalOf(write(
            stampOf(DAY, '23:59:59.250'), statementOf({
                requester: P,
            }),
        ));
        assertStrictEquals(last.retryAfterSeconds, 1);
    });
    await write(stampOf(NEXT_DAY, '00:00:00.000'), statementOf({
        requester: P,
    }));
    assertStrictEquals(standIn.ran, 2);
});

Deno.test('a stamp one day behind is counted in the day held',
    async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    await write(stampOf(NEXT_DAY, '00:00:01.000'), statementOf({
        requester: P, count: SMALL_WRITE_BUDGET.rows,
    }));
    await captureConsole('warn', async () => {
        const late = await refusalOf(write(
            stampOf(DAY, '23:59:59.000'), statementOf({
                requester: P,
            }),
        ));
        assertStrictEquals(
            late.retryAfterSeconds, MS_PER_DAY / MS_PER_SECOND + 1,
        );
    });
});

Deno.test('an established organization has the large budget and'
    + ' a young one the small', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const young = generateIdentifier();
    const established = generateIdentifier();
    standIn.established.add(established);
    // Each person writes once, so no one's own budget refuses.
    const person = () => generateIdentifier();
    await write(MORNING, statementOf({
        requester: person(), organization: young,
        count: SMALL_WRITE_BUDGET.rows,
    }));
    await captureConsole('warn', () => refusalOf(write(
        MORNING, statementOf({
            requester: person(), organization: young,
        }),
    )));
    await write(MORNING, statementOf({
        requester: person(), organization: established,
        count: SMALL_WRITE_BUDGET.rows,
    }));
    await write(MORNING, statementOf({
        requester: person(), organization: established,
    }));
    await write(MORNING, statementOf({
        requester: person(), organization: established,
        count: ORGANIZATION_WRITE_BUDGET.rows
            - SMALL_WRITE_BUDGET.rows - 1,
    }));
    await captureConsole('warn', () => refusalOf(write(
        MORNING, statementOf({
            requester: person(), organization: established,
        }),
    )));
});

Deno.test('a write is charged to whoever asked, too', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const first = generateIdentifier();
    const second = generateIdentifier();
    standIn.established.add(first);
    standIn.established.add(second);
    await write(MORNING, statementOf({
        requester: P, organization: first,
        count: SMALL_WRITE_BUDGET.rows,
    }));
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: first,
        })));
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: second,
        })));
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['writes of ' + P, 'writes of ' + P],
    );
    await write(MORNING, statementOf({
        requester: Q, organization: first,
    }));
    // A refused statement is charged to no one: a young
    // organization it would have spent still admits.
    const young = generateIdentifier();
    await captureConsole('warn', () => refusalOf(write(
        MORNING, statementOf({
            requester: P, organization: young,
            count: SMALL_WRITE_BUDGET.rows,
        }),
    )));
    await write(MORNING, statementOf({
        requester: Q, organization: young,
    }));
});

Deno.test('sign-ins have a count of their own', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const organization = generateIdentifier();
    standIn.established.add(organization);
    const signedIn = generateIdentifier();
    await write(MORNING, statementOf({
        requester: signedIn, count: SMALL_WRITE_BUDGET.rows,
    }));
    await captureConsole('warn', () => refusalOf(write(
        MORNING, statementOf({ requester: signedIn }),
    )));
    await write(MORNING, statementOf({
        requester: signedIn, organization,
    }));
    const writer = generateIdentifier();
    await write(MORNING, statementOf({
        requester: writer, organization,
        count: SMALL_WRITE_BUDGET.rows,
    }));
    await captureConsole('warn', () => refusalOf(write(
        MORNING, statementOf({ requester: writer, organization }),
    )));
    await write(MORNING, statementOf({ requester: writer }));
});

Deno.test('a service\'s sign-ins are charged to it and to its'
    + ' organization', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const established = generateIdentifier();
    standIn.established.add(established);
    const young = generateIdentifier();
    const [busy, quiet] = [generateIdentifier(), generateIdentifier()];
    standIn.services.set(busy, {
        organization: established, state: 'accepted',
    });
    standIn.services.set(quiet, {
        organization: young, state: 'accepted',
    });
    await write(MORNING, statementOf({
        requester: busy, count: SMALL_WRITE_BUDGET.rows,
    }));
    await write(MORNING, statementOf({
        requester: quiet, count: SMALL_WRITE_BUDGET.rows,
    }));
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: busy,
        })));
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: young,
        })));
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['sign-ins of ' + busy, 'organization ' + young],
    );
    await write(MORNING, statementOf({
        requester: P, organization: established,
    }));
});

Deno.test('a service whose seat has ended is charged to the'
    + ' organization it was made in', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const former = generateIdentifier();
    const service = generateIdentifier();
    standIn.services.set(service, {
        organization: former, state: 'removed',
    });
    await write(MORNING, statementOf({
        requester: service, count: SMALL_WRITE_BUDGET.rows,
    }));
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: service,
        })));
        await refusalOf(write(MORNING, statementOf({
            requester: P, organization: former,
        })));
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['organization ' + former, 'organization ' + former],
    );
});

Deno.test('the system identity is charged nothing', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const young = generateIdentifier();
    for (const organization of [young, undefined]) {
        await write(MORNING, statementOf({
            requester: SYSTEM_MEMBER_ID,
            ...(organization === undefined ? {} : { organization }),
            count: SMALL_WRITE_BUDGET.rows,
            bytes: 1,
        }));
        await write(MORNING, statementOf({
            requester: SYSTEM_MEMBER_ID,
            ...(organization === undefined ? {} : { organization }),
        }));
    }
    await write(MORNING, statementOf({
        requester: P, organization: young,
    }));
    assertStrictEquals(standIn.ran, 5);
    assertEquals(standIn.reads, { ages: 1, kinds: 1, seats: 0 });
});

Deno.test('a row that did not insert costs nothing', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const young = generateIdentifier();
    standIn.inserts = false;
    await write(MORNING, statementOf({
        requester: P, organization: young,
        count: SMALL_WRITE_BUDGET.rows, bytes: 32 * MEBIBYTE,
    }));
    standIn.inserts = true;
    await write(MORNING, statementOf({
        requester: P, organization: young,
    }));
    assertStrictEquals(standIn.ran, 2);
});

Deno.test('a statement that fails gives back what it reserved',
    async () => {
        const standIn = new StandIn();
        const write = writerOver(standIn);
        const young = generateIdentifier();
        standIn.failures = 1;
        await assertRejects(
            () => write(MORNING, statementOf({
                requester: P, organization: young,
                count: SMALL_WRITE_BUDGET.rows,
            })),
            Error,
            STATEMENT_FAILED,
        );
        await write(MORNING, statementOf({
            requester: P, organization: young,
        }));
        assertStrictEquals(standIn.ran, 1);
    });

Deno.test('a stamp two days behind the day held starts the day'
    + ' again', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    await write(stampOf(A_YEAR_AHEAD, '09:00:00.000'), statementOf({
        requester: P, bytes: FAR_AHEAD_BYTES,
    }));
    await write(MORNING, statementOf({ requester: P, bytes: 1 }));
    assertStrictEquals(standIn.ran, 2);
});

Deno.test('an age and a kind are read once a day', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const organization = generateIdentifier();
    standIn.established.add(organization);
    const service = generateIdentifier();
    standIn.services.set(service, {
        organization, state: 'accepted',
    });
    for (const day of [DAY, DAY, NEXT_DAY, NEXT_DAY]) {
        const stamp = stampOf(day, '12:00:00.000');
        await write(stamp, statementOf({
            requester: P, organization,
        }));
        await write(stamp, statementOf({ requester: P }));
        await write(stamp, statementOf({ requester: service }));
    }
    assertEquals(standIn.reads, { ages: 2, kinds: 4, seats: 2 });
});

// P's sign-ins spent, by a statement that rings no
// organization.
function spentSignIns(write: Writer): Promise<unknown> {
    return write(MORNING, statementOf({
        requester: P, count: SMALL_WRITE_BUDGET.rows,
    }));
}

function ticketSpend(requester: Id): StatementBind[] {
    return statementOf({
        requester, method: 'DELETE', path: PASSWORD_TICKETS_PATH,
    });
}

Deno.test('a request\'s later statements land once its first'
    + ' is admitted', async () => {
    const standIn = new StandIn();
    const request = requestOver(standIn);
    const admitted = request(MORNING);
    await admitted(statementOf({ requester: P }));
    await request(MORNING)(statementOf({
        requester: P, count: SMALL_WRITE_BUDGET.rows,
    }));
    await admitted(statementOf({ requester: P }));
    await admitted(statementOf({ requester: P }));
    const refused = request(MORNING);
    await captureConsole('warn', async () => {
        await refusalOf(refused(statementOf({ requester: P })));
        await refusalOf(refused(statementOf({ requester: P })));
    });
    assertStrictEquals(standIn.ran, 4);
});

Deno.test('a spent organization refuses a statement with any row'
    + ' outside the roster', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const young = generateIdentifier();
    await write(MORNING, statementOf({
        requester: Q, organization: young,
        count: SMALL_WRITE_BUDGET.rows,
    }));
    const roster = () => statementOf({
        requester: P, organization: young, path: MEMBERSHIPS_PATH,
    });
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, [
            ...roster(),
            ...statementOf({ requester: P, organization: young }),
        ]));
        await refusalOf(write(MORNING, [
            ...statementOf({ requester: P, organization: young }),
            ...roster(),
        ]));
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['organization ' + young, 'organization ' + young],
    );
    await write(MORNING, roster());
});

Deno.test('only a formed revocation at the requester\'s own tokens'
    + ' passes a spent count', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    await spentSignIns(write);
    const { calls } = await captureConsole('warn', async () => {
        await refusalOf(write(MORNING, statementOf({
            requester: P, path: tokensPrefixFor(Q), formed: true,
        })));
        await refusalOf(write(MORNING, statementOf({
            requester: P, path: tokensPrefixFor(P), bytes: 1,
        })));
    });
    assertStrictEquals(calls.length, 2);
    await write(MORNING, statementOf({
        requester: P, path: tokensPrefixFor(P), formed: true,
        count: CHAIN_LENGTH, bytes: MEBIBYTE,
    }));
});

Deno.test('a reset by mail on an unspent count keeps the day\'s'
    + ' one', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    await write(MORNING, ticketSpend(P));
    await spentSignIns(write);
    await captureConsole('warn', () => refusalOf(
        write(MORNING, statementOf({ requester: P })),
    ));
    await write(MORNING, ticketSpend(P));
    await write(MORNING, statementOf({ requester: P }));
});

Deno.test('a ticket spend that does not land empties nothing',
    async () => {
        const standIn = new StandIn();
        const write = writerOver(standIn);
        await spentSignIns(write);
        standIn.inserts = false;
        await write(MORNING, ticketSpend(P));
        standIn.inserts = true;
        await captureConsole('warn', () => refusalOf(
            write(MORNING, statementOf({ requester: P })),
        ));
        await write(MORNING, ticketSpend(P));
        await write(MORNING, statementOf({ requester: P }));
    });

Deno.test('a statement in flight across a reset gives back no'
    + ' more than its count holds', async () => {
    const standIn = new StandIn();
    const write = writerOver(standIn);
    const held = standIn.hold();
    const flying = write(MORNING, statementOf({
        requester: P, bytes: MEBIBYTE,
    }));
    await held.reached;
    await write(MORNING, statementOf({
        requester: P, bytes: SMALL_WRITE_BUDGET.bytes,
    }));
    await write(MORNING, ticketSpend(P));
    held.release(false);
    await flying;
    await write(MORNING, statementOf({
        requester: P, bytes: SMALL_WRITE_BUDGET.bytes,
    }));
    await captureConsole('warn', () => refusalOf(
        write(MORNING, statementOf({ requester: P })),
    ));
});

// ---- through the API, over a budgeted memory backend ----

// The request clock: noon UTC on one day, a millisecond on
// for each reading, so the stamps it mints stay strictly
// ordered and the whole run stays in the one afternoon.
const NOON = Date.parse(DAY + 'T12:00:00.000Z');
const SECONDS_FROM_NOON = MS_PER_DAY / 2 / MS_PER_SECOND;
const OLDER = '2026-01-01T00:00:00.000000Z';
const PADDED = 'x'.repeat(MEBIBYTE);
// Far more than the small budget's bytes take, so a budget
// that never refuses ends the loop.
const MOST_PADDED_IDEAS = 64;

function ideaOf(padding: string): Record<string, unknown> {
    return {
        title: 'An idea',
        position: 1,
        problem_statement: padding,
        target_users: 't',
        proposed_solution: 's',
        expected_outcome: 'o',
        success_metrics: 'm',
        state: 'active',
    };
}

// The request clock from `start`, a millisecond on for each
// reading; `jump` moves it on by as many more.
async function onClock(
    start: number,
    body: (jump: (ms: number) => void) => Promise<void>,
): Promise<void> {
    let readings = 0;
    let jumped = 0;
    setClockForTest(() => start + jumped + readings++);
    try {
        await body((ms) => {
            jumped += ms;
        });
    } finally {
        resetClock();
    }
}

function withNoonClock(body: () => Promise<void>): Promise<void> {
    return onClock(NOON, body);
}

type Answer = {
    readonly status: number,
    readonly retryAfter: string | null,
    readonly body: unknown,
};

async function answerOf(response: Response): Promise<Answer> {
    const text = await response.text();
    return {
        status: response.status,
        retryAfter: response.headers.get('retry-after'),
        body: text === '' ? undefined : JSON.parse(text),
    };
}

async function call(
    db: ServedDbAdapter,
    request: Request | Promise<Request>,
): Promise<Answer> {
    return answerOf(await handleRequest(db, await request));
}

function putIdea(
    db: ServedDbAdapter,
    organization: Id,
    token: string,
    padding: string,
): Promise<Answer> {
    return call(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + organization + '/ideas/'
            + generateIdentifier(),
        token,
        body: ideaOf(padding),
    }));
}

// PUTs padded ideas until one is refused: how many landed,
// and the refusal.
async function spendWith(
    db: ServedDbAdapter,
    organization: Id,
    token: string,
): Promise<{ readonly landed: number, readonly refusal: Answer }> {
    for (let landed = 0; landed < MOST_PADDED_IDEAS; landed++) {
        const answer = await putIdea(db, organization, token, PADDED);
        if (answer.status !== 201) {
            return { landed, refusal: answer };
        }
    }
    throw new Error(MOST_PADDED_IDEAS + ' padded ideas all landed');
}

function assertSpent(answer: Answer): void {
    assertEquals(answer, {
        status: 429,
        retryAfter: String(SECONDS_FROM_NOON),
        body: { error: WRITE_BUDGET_SPENT },
    });
}

// A refusal by a spent budget, after a run long enough to
// move the request clock on by seconds.
function assertRefused(answer: Answer): void {
    assertEquals(
        { status: answer.status, body: answer.body },
        { status: 429, body: { error: WRITE_BUDGET_SPENT } },
    );
    const seconds = Number(answer.retryAfter);
    assert(Number.isInteger(seconds) && seconds > 0);
}

async function servedDb(): Promise<ServedDbAdapter> {
    const db = servedMemoryDbAdapterOver(
        new MemoryStorageBackend(), TEST_NOTIFICATION_LIMITS,
    );
    await db.postSchemaCreation();
    return db;
}

async function seededPerson(
    db: ServedDbAdapter,
    name: string,
): Promise<Id> {
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name, email: id.toLowerCase() + '@young.test',
        phone: '', bio: '',
    });
    return id;
}

function adminTokenOf(admin: Id, organization: Id): Promise<string> {
    return claimToken({
        sub: admin,
        organization,
        organizations: [organization],
        roles: ['admin:' + organization],
    });
}

async function pairCount(db: ServedDbAdapter): Promise<number> {
    return (await db.messagePairs.getAll()).length;
}

Deno.test('a member who spends a young organization\'s day can'
    + ' still be removed', () => withNoonClock(async () => {
    const db = await servedDb();
    const young = generateIdentifier();
    const admin = await seededPerson(db, 'Admin');
    const spender = await seededPerson(db, 'Spender');
    const other = await seededPerson(db, 'Other');
    // A sign-up's organization, made this morning. Each of the
    // three is seated here and nowhere else.
    await putOrganizationDocument(db, young, 'Young', admin, nowUtc());
    await seedSeat(db, young, admin, 'admin');
    await seedSeat(db, young, spender, 'member');
    await seedSeat(db, young, other, 'member');
    const adminToken = await adminTokenOf(admin, young);
    const mailed = mailHandler(alwaysSent);
    const invited = await mailed.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + young + '/invitations/',
        token: adminToken,
        body: {
            email: 'invitee@young.test',
            at: OLDER,
            expiresAt: '2099-12-31T00:00:00.000000Z',
        },
    }));
    assertStrictEquals(invited.status, 201);
    const invitee = (await invited.json() as { identity_id: Id })
        .identity_id;
    await mailed.mail.supervisor.settled();
    const { calls } = await captureConsole('warn', async () => {
        const spent = await spendWith(
            db, young, await organizationToken(spender, young),
        );
        assert(spent.landed > 0);
        assertSpent(spent.refusal);
        const before = await pairCount(db);
        const otherToken = await organizationToken(other, young);
        assertSpent(await putIdea(db, young, otherToken, 'p'));
        assertStrictEquals(await pairCount(db), before);
        assertSpent(await putIdea(db, young, adminToken, 'p'));
        assertStrictEquals(await pairCount(db), before);
    });
    assertEquals(
        calls.map((call) => call[0]),
        [WRITE_BUDGET_LOGGED, WRITE_BUDGET_LOGGED, WRITE_BUDGET_LOGGED],
    );
    assertStrictEquals(
        (calls[0]![1] as { key: string }).key,
        'organization ' + young,
    );
    const read = await call(db, apiRequest({
        method: 'GET',
        path: '/identities/' + other + '/pii',
        token: await organizationToken(other, young),
    }));
    assertStrictEquals(read.status, 200);
    const removed = await call(db, invitationLatched(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + young + '/invitations/'
            + membershipNameOf(young, spender),
        token: adminToken,
        body: { state: 'removed', at: OLDER },
    })));
    assertStrictEquals(removed.status, 200);
    const revoked = await call(db, invitationLatched(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + young + '/invitations/'
            + membershipNameOf(young, invitee),
        token: adminToken,
        body: { state: 'revoked', at: OLDER },
    })));
    assertStrictEquals(revoked.status, 200);
    const signedOut = await call(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + other + '/token-revocations/'
            + generateIdentifier(),
        token: adminToken,
        body: { at: OLDER },
    }));
    assertStrictEquals(signedOut.status, 201);
}));

Deno.test('an organization admin past their own budget is refused'
    + ' a removal too', () => withNoonClock(async () => {
    const db = await servedDb();
    // Made by the seed, so its budget is the large one, which
    // one person's cannot spend.
    const established = generateIdentifier();
    const admin = await seededPerson(db, 'Admin');
    const member = await seededPerson(db, 'Member');
    await seedSeat(db, established, admin, 'admin');
    await seedSeat(db, established, member, 'member');
    const adminToken = await adminTokenOf(admin, established);
    const { calls } = await captureConsole('warn', async () => {
        const spent = await spendWith(db, established, adminToken);
        assertSpent(spent.refusal);
        const before = await pairCount(db);
        assertSpent(await call(db, invitationLatched(db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + established + '/invitations/'
                + membershipNameOf(established, member),
            token: adminToken,
            body: { state: 'removed', at: OLDER },
        }))));
        assertStrictEquals(await pairCount(db), before);
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['writes of ' + admin, 'writes of ' + admin],
    );
    const own = await putIdea(
        db, established,
        await organizationToken(member, established), 'p',
    );
    assertStrictEquals(own.status, 201);
}));

// A busy writer meets the day's end in a chat as anywhere:
// the send under a live idea is refused before its
// statement, and nothing is stored.
Deno.test('a spent day refuses a chat send 429 with Retry-After',
    () => withNoonClock(async () => {
    const db = await servedDb();
    const established = generateIdentifier();
    const admin = await seededPerson(db, 'Admin');
    await seedSeat(db, established, admin, 'admin');
    const adminToken = await adminTokenOf(admin, established);
    const idea = '/organizations/' + established + '/ideas/'
        + generateIdentifier();
    const landed = await call(db, apiRequest({
        method: 'PUT',
        path: idea,
        token: adminToken,
        body: ideaOf('p'),
    }));
    assertStrictEquals(landed.status, 201);
    await captureConsole('warn', async () => {
        assertRefused((await spendWith(
            db, established, adminToken,
        )).refusal);
        const before = await pairCount(db);
        assertRefused(await call(db, apiRequest({
            method: 'PUT',
            path: idea + '/chat/' + generateIdentifier(),
            token: adminToken,
            body: { text: 'Hello', sent_at: OLDER, at: OLDER },
            headers: { 'If-None-Match': '*' },
        })));
        assertStrictEquals(await pairCount(db), before);
    });
}));

// ---- the rule's edges, through the API ----

// A burst far larger than the writes one member's budget
// admits in turn.
const BURST = 96;
// A header a sign-in carries to fill a count faster, and the
// most sign-ins a loop tries before it gives up on a refusal:
// far more than a small budget's bytes take at that size.
const HEADER_PADDING = 'x'.repeat(60_000);
const MOST_PADDED_SIGN_INS = 1_000;
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-write-budget';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
const OLD_PASSWORD = 'an old password';
const NEW_PASSWORD = 'a new passphrase';
const NEWER_PASSWORD = 'a newer passphrase';
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})/;
const FAR_EXPIRY = '2099-12-31T00:00:00.000000Z';
const REUSE = 'refresh token reuse or unknown';
// A body under the listener's edge, and the most requests the
// listener's pin sends before it gives up on a refusal.
const EDGE_PADDING = 1_000_000;
const LISTENER_TRIES = 20;

// Ideas that leave an organization admin's own count just
// short of its mark, and the spaces of the invitation that
// crosses it.
const PADDED_BEFORE_CROSSING = 15;
const FILLER_BYTES = [250_000, 400_000];
const CROSSING_SPACES = 1_000_000;

const scratch = scratchDirectories('fusion-write-budget-');

type Door = ReturnType<typeof mailHandler>;

type Place = {
    readonly db: ServedDbAdapter,
    readonly organization: Id,
    readonly admin: Id,
    readonly adminToken: string,
    readonly door: Door,
};

// An organization with its organization admin, made by the
// seed, so established, or by the organization admin's
// sign-up, so young.
async function placeOf(age: 'young' | 'established'): Promise<Place> {
    const db = await servedDb();
    const organization = generateIdentifier();
    const admin = await seededPerson(db, 'Admin');
    if (age === 'young') {
        await putOrganizationDocument(
            db, organization, 'Young', admin, nowUtc(),
        );
    }
    await seedSeat(db, organization, admin, 'admin');
    return {
        db, organization, admin,
        adminToken: await adminTokenOf(admin, organization),
        door: mailHandler(alwaysSent),
    };
}

// A member seated in the place and nowhere else, and their
// token there.
async function memberOf(place: Place): Promise<{
    readonly id: Id,
    readonly token: string,
}> {
    const id = await seededPerson(place.db, 'Member');
    await seedSeat(place.db, place.organization, id, 'member');
    return {
        id, token: await organizationToken(id, place.organization),
    };
}

// A service seated in the place, as the organization admin
// makes one.
async function serviceOf(place: Place): Promise<Id> {
    const id = generateIdentifier();
    await seedServiceIdentity(place.db, id);
    await seedSeat(place.db, place.organization, id, 'member');
    return id;
}

// The service's registration, with a key of its own: what
// signs its client assertions.
async function registered(
    place: Place,
    service: Id,
): Promise<Awaited<ReturnType<typeof makeAssertionSigner>>> {
    const signer = await makeAssertionSigner('ES256');
    await seedClientRegistration(place.db, service, {
        grant_types: 'client_credentials',
        redirect_uris: '', jwks: signer.jwks,
        aud: 'fusion-angle', status: 'active',
    });
    return signer;
}

// A client-credentials grant, its assertion signed now.
async function clientCredentials(
    service: Id,
    signer: Awaited<ReturnType<typeof makeAssertionSigner>>,
): Promise<Request> {
    const issuedAt = nowEpochSeconds();
    const lifted = withoutCredentialFields({
        grant_type: 'client_credentials',
        client_id: service,
        client_assertion: await signer.sign({
            iss: service, sub: service, aud: 'fusion-angle',
            iat: issuedAt, exp: issuedAt + SECONDS_PER_HOUR,
            jti: generateIdentifier(),
        }),
    });
    return apiRequest({
        method: 'POST',
        path: '/authentication/token',
        body: lifted.body,
        headers: lifted.headers,
    });
}

// The access token a registered service's grant issues.
async function serviceTokenOf(place: Place, service: Id): Promise<string> {
    const granted = await handleRequest(
        place.db,
        await clientCredentials(service, await registered(place, service)),
    );
    assertStrictEquals(granted.status, 200);
    await granted.body?.cancel();
    return authParamOf(granted, 'access_token');
}

async function withPassword(
    db: ServedDbAdapter,
    id: Id,
): Promise<void> {
    await seedIdentityCredential(
        db, id, generateIdentifier(), {
            identity_id: id,
            kind: 'password',
            status: 'set',
            at: OLDER,
        },
        await testHashPassword(OLD_PASSWORD),
    );
}

function emailOf(id: Id): string {
    return id.toLowerCase() + '@young.test';
}

// A request whose JSON body trails `spaces` spaces, which the
// stored request keeps.
function paddedRequest(input: {
    readonly method: string,
    readonly path: string,
    readonly token: string,
    readonly body: unknown,
    readonly spaces: number,
    readonly headers?: Readonly<Record<string, string>>,
}): Request {
    const body = JSON.stringify(input.body) + ' '.repeat(input.spaces);
    return new Request('http://localhost' + input.path, {
        method: input.method,
        headers: {
            ...(input.headers ?? {}),
            'authorization': 'Bearer ' + input.token,
            'content-type': 'application/json',
            'content-length': String(
                new TextEncoder().encode(body).byteLength,
            ),
            'operation-id': generateIdentifier(),
        },
        body,
    });
}

async function inviting(
    place: Place,
    email: string,
    spaces: number,
): Promise<{ readonly answer: Answer, readonly name: string }> {
    const response = await place.door.handle(place.db, paddedRequest({
        method: 'POST',
        path: '/organizations/' + place.organization + '/invitations/',
        token: place.adminToken,
        body: { email, at: OLDER, expiresAt: FAR_EXPIRY },
        spaces,
    }));
    await place.door.mail.supervisor.settled();
    const answer = await answerOf(response);
    const invitee = (answer.body as { identity_id?: Id }).identity_id;
    return {
        answer,
        name: invitee === undefined
            ? ''
            : membershipNameOf(place.organization, invitee),
    };
}

async function deliveriesOf(
    db: ServedDbAdapter,
    name: string,
): Promise<number> {
    return (await db.messagePairs.getCollectionPairs(
        deliveriesPathOf(name),
    )).length;
}

async function resending(place: Place, name: string): Promise<Answer> {
    const head = await place.db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    if (head === null) throw new Error('no invitation ' + name);
    const response = await place.door.handle(place.db, apiRequest({
        method: 'POST',
        path: '/organizations/' + place.organization + '/invitations/'
            + name + '/deliveries/',
        token: place.adminToken,
        body: { at: nowUtc() },
        headers: { 'If-Match': '"' + head.id + '"' },
    }));
    await place.door.mail.supervisor.settled();
    return answerOf(response);
}

// ---- sign-in, as the web client does it ----

type Session = {
    readonly access: string,
    readonly refresh: string,
};

function authParamOf(response: Response, name: string): string {
    const info = response.headers.get('authentication-info');
    assert(info !== null, 'the answer carries authentication-info');
    const match = new RegExp(
        '(?:^|\\s)' + name + '="([^"]*)"',
    ).exec(info);
    if (match === null || match[1] === undefined) {
        throw new Error('authentication-info lacks ' + name);
    }
    return match[1];
}

function authorizing(
    authorization: string,
    method: string,
): Request {
    return apiRequest({
        method: 'POST',
        path: '/authentication/authorize',
        headers: { authorization },
        body: { method, client_id: CLIENT, ...CHALLENGE },
    });
}

function codeGrant(code: string): Request {
    return apiRequest({
        method: 'POST',
        path: '/authentication/token',
        headers: { authorization: basicAuthorization(code, VERIFIER) },
        body: { grant_type: 'authorization_code', client_id: CLIENT },
    });
}

function refreshing(refresh: string): Request {
    return apiRequest({
        method: 'POST',
        path: '/authentication/token',
        headers: {
            cookie: 'refresh_token=' + refresh,
            'x-padding': HEADER_PADDING,
        },
        body: { grant_type: 'refresh' },
    });
}

async function sessionFrom(
    place: Place,
    code: string,
): Promise<Session> {
    const response = await handleRequest(place.db, codeGrant(code));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
    return {
        access: authParamOf(response, 'access_token'),
        refresh: refreshTokenFromSetCookie(response),
    };
}

async function signedIn(
    place: Place,
    id: Id,
    password: string,
): Promise<Session> {
    const authorized = await handleRequest(place.db, authorizing(
        basicAuthorization(emailOf(id), password), 'password',
    ));
    assertStrictEquals(authorized.status, 200);
    await authorized.body?.cancel();
    return sessionFrom(place, authParamOf(authorized, 'code'));
}

// Refreshes from `refresh` on, each with a padded header,
// until one is refused: the token last issued, and the
// refusal.
async function burning(
    place: Place,
    refresh: string,
): Promise<{ readonly refresh: string, readonly refusal: Answer }> {
    let latest = refresh;
    for (let tried = 0; tried < MOST_PADDED_SIGN_INS; tried++) {
        const response = await handleRequest(
            place.db, refreshing(latest),
        );
        if (response.status !== 200) {
            return { refresh: latest, refusal: await answerOf(response) };
        }
        latest = refreshTokenFromSetCookie(response);
        await response.body?.cancel();
    }
    throw new Error(MOST_PADDED_SIGN_INS + ' refreshes all landed');
}

// The token of the link forgot password mails for `id`.
async function linkFor(place: Place, id: Id): Promise<string> {
    const before = place.door.sender.messages.length;
    const asked = await place.door.handle(place.db, apiRequest({
        method: 'POST',
        path: '/authentication/password-tickets/',
        body: { email: emailOf(id) },
    }));
    assertStrictEquals(asked.status, 202);
    await asked.body?.cancel();
    await place.door.mail.supervisor.settled();
    const message = place.door.sender.messages[before];
    assert(message !== undefined, 'forgot password mailed a link');
    const token = LINK_TOKEN.exec(message.text)?.[1];
    if (token === undefined) throw new Error('no token in the link');
    return token;
}

// The set-password link redeemed, and its code exchanged:
// each status, and the refresh token of the session the
// exchange began.
async function resetting(
    place: Place,
    id: Id,
    password: string,
): Promise<{
    readonly redeemed: number,
    readonly exchanged: number,
    readonly refresh: string,
}> {
    const token = await linkFor(place, id);
    const redeemed = await handleRequest(place.db, authorizing(
        basicAuthorization(token, password), 'set-password',
    ));
    await redeemed.body?.cancel();
    if (redeemed.status !== 200) {
        return { redeemed: redeemed.status, exchanged: 0, refresh: '' };
    }
    const exchanged = await handleRequest(
        place.db, codeGrant(authParamOf(redeemed, 'code')),
    );
    await exchanged.body?.cancel();
    return {
        redeemed: redeemed.status,
        exchanged: exchanged.status,
        refresh: exchanged.status === 200
            ? refreshTokenFromSetCookie(exchanged)
            : '',
    };
}

// A person seated in an established organization, with a
// password, and their first session.
async function signedInPerson(): Promise<{
    readonly place: Place,
    readonly id: Id,
    readonly session: Session,
}> {
    const place = await placeOf('established');
    const { id } = await memberOf(place);
    await withPassword(place.db, id);
    return {
        place, id, session: await signedIn(place, id, OLD_PASSWORD),
    };
}

Deno.test('a burst lands what the same writes land in turn',
    () => withNoonClock(async () => {
        const inTurn = await placeOf('established');
        const one = await memberOf(inTurn);
        const burst = await placeOf('established');
        const other = await memberOf(burst);
        const { result: answers } = await captureConsole(
            'warn', async () => ({
                spent: await spendWith(
                    inTurn.db, inTurn.organization, one.token,
                ),
                burst: await Promise.all(Array.from(
                    { length: BURST },
                    () => putIdea(
                        burst.db, burst.organization, other.token,
                        PADDED,
                    ),
                )),
            }),
        );
        assertStrictEquals(
            answers.burst.filter((answer) => answer.status === 201)
                .length,
            answers.spent.landed,
        );
    }));

Deno.test('a service\'s own rows wait for its organization',
    () => withNoonClock(async () => {
        const place = await placeOf('young');
        const service = await serviceOf(place);
        await captureConsole('warn', async () => {
            await spendWith(
                place.db, place.organization, place.adminToken,
            );
            const before = await pairCount(place.db);
            assertSpent(await call(place.db, paddedRequest({
                method: 'PUT',
                path: '/identities/' + service + '/token-revocations/'
                    + generateIdentifier(),
                token: await organizationToken(
                    service, place.organization,
                ),
                body: { at: OLDER },
                spaces: MEBIBYTE,
            })));
            assertStrictEquals(await pairCount(place.db), before);
        });
    }));

Deno.test('one service cannot spend its organization\'s day by'
    + ' signing in', () => withNoonClock(async () => {
    const place = await placeOf('established');
    const service = await serviceOf(place);
    const bearer = await serviceTokenOf(place, service);
    const exchanging = () => apiRequest({
        method: 'POST',
        path: '/authentication/token',
        token: bearer,
        headers: { 'x-padding': HEADER_PADDING },
        body: { grant_type: 'token-exchange' },
    });
    await captureConsole('warn', async () => {
        for (let tried = 0; ; tried++) {
            if (tried === MOST_PADDED_SIGN_INS) {
                throw new Error(
                    MOST_PADDED_SIGN_INS + ' exchanges all landed',
                );
            }
            const answer = await call(place.db, exchanging());
            if (answer.status === 200) continue;
            assertRefused(answer);
            break;
        }
    });
    const member = await memberOf(place);
    const idea = await putIdea(
        place.db, place.organization, member.token, 'p',
    );
    assertStrictEquals(idea.status, 201);
}));

Deno.test('a removed service is charged to the organization it'
    + ' was made in', () => withNoonClock(async () => {
    const place = await placeOf('young');
    const service = await serviceOf(place);
    const sign = await registered(place, service);
    const removed = await call(place.db, invitationLatched(
        place.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + place.organization
                + '/invitations/'
                + membershipNameOf(place.organization, service),
            token: place.adminToken,
            body: { state: 'removed', at: OLDER },
        }),
    ));
    assertStrictEquals(removed.status, 200);
    await captureConsole('warn', async () => {
        await spendWith(place.db, place.organization, place.adminToken);
        assertSpent(await call(
            place.db, await clientCredentials(service, sign),
        ));
    });
}));

Deno.test('an invitation answers alike with and without a'
    + ' password', () => withNoonClock(async () => {
    const place = await placeOf('young');
    const member = await memberOf(place);
    const holder = await seededPerson(place.db, 'Holder');
    await withPassword(place.db, holder);
    await captureConsole('warn', () => spendWith(
        place.db, place.organization, member.token,
    ));
    const withOne = await inviting(place, emailOf(holder), 0);
    const without = await inviting(place, 'newcomer@young.test', 0);
    assertEquals(
        [withOne.answer.status, without.answer.status], [201, 201],
    );
    assertStrictEquals(place.door.sender.messages.length, 2);
}));

Deno.test('a Resend is never refused after its mail',
    () => withNoonClock(async () => {
        const place = await placeOf('established');
        const holder = await seededPerson(place.db, 'Holder');
        await withPassword(place.db, holder);
        const withOne = await inviting(place, emailOf(holder), 0);
        const without = await inviting(place, 'newcomer@young.test', 0);
        await captureConsole('warn', () => spendWith(
            place.db, place.organization, place.adminToken,
        ));
        for (const { name } of [withOne, without]) {
            const mails = place.door.sender.messages.length;
            const records = await deliveriesOf(place.db, name);
            const resent = await resending(place, name);
            assertStrictEquals(resent.status, 201);
            assertStrictEquals(
                place.door.sender.messages.length, mails + 1,
            );
            assertStrictEquals(
                await deliveriesOf(place.db, name), records + 1,
            );
        }
    }));

Deno.test('an invitation that crosses the mark records its'
    + ' delivery', () => withNoonClock(async () => {
    const place = await placeOf('established');
    const { calls } = await captureConsole('warn', async () => {
        for (const padding of [
            ...Array.from({ length: PADDED_BEFORE_CROSSING }, () =>
                PADDED),
            ...FILLER_BYTES.map((bytes) => 'x'.repeat(bytes)),
        ]) {
            const idea = await putIdea(
                place.db, place.organization, place.adminToken,
                padding,
            );
            assertStrictEquals(idea.status, 201);
        }
        const crossing = await inviting(
            place, 'crossing@young.test', CROSSING_SPACES,
        );
        assertStrictEquals(crossing.answer.status, 201);
        assertStrictEquals(await deliveriesOf(place.db, crossing.name), 1);
        assertStrictEquals(place.door.sender.messages.length, 1);
        const before = await pairCount(place.db);
        const next = await inviting(place, 'next@young.test', 0);
        assertSpent(next.answer);
        assertStrictEquals(await pairCount(place.db), before);
        assertStrictEquals(place.door.sender.messages.length, 1);
    });
    assertEquals(
        calls.map((call) => (call[1] as { key: string }).key),
        ['writes of ' + place.admin],
    );
}));

// The thief rotates the owner's session until its sign-ins
// are spent; the owner resets by mail.
async function burnedAndReset(): Promise<{
    readonly place: Place,
    readonly id: Id,
    readonly thief: string,
    readonly reset: Awaited<ReturnType<typeof resetting>>,
}> {
    const { place, id, session } = await signedInPerson();
    const { result: burnt } = await captureConsole(
        'warn', () => burning(place, session.refresh),
    );
    assertRefused(burnt.refusal);
    return {
        place, id, thief: burnt.refresh,
        reset: await resetting(place, id, NEW_PASSWORD),
    };
}

Deno.test('a thief cannot stop the reset by mail',
    () => withNoonClock(async () => {
        const { place, thief, reset } = await burnedAndReset();
        assertEquals(
            [reset.redeemed, reset.exchanged], [200, 200],
        );
        const renewed = await handleRequest(
            place.db, refreshing(reset.refresh),
        );
        await renewed.body?.cancel();
        assertStrictEquals(renewed.status, 200);
        const stolen = await captureConsole('warn', () => call(
            place.db, refreshing(thief),
        ));
        assertStrictEquals(stolen.result.status, 401);
    }));

Deno.test('the reset empties the sign-ins once a day',
    () => withNoonClock(async () => {
        const { place, id, reset } = await burnedAndReset();
        assertEquals(
            [reset.redeemed, reset.exchanged], [200, 200],
        );
        const again = await signedIn(place, id, NEW_PASSWORD);
        await captureConsole('warn', async () => {
            assertRefused(
                (await burning(place, again.refresh)).refusal,
            );
            const second = await resetting(place, id, NEWER_PASSWORD);
            assertEquals(
                [second.redeemed, second.exchanged], [200, 429],
            );
        });
    }));

Deno.test('a stale refresh token revokes its chain when the'
    + ' sign-ins are spent', () => onClock(
    Date.parse(DAY + 'T23:00:00.000Z'), async (jump) => {
        const { place, id, session } = await signedInPerson();
        const { result: burnt } = await captureConsole(
            'warn', () => burning(place, session.refresh),
        );
        assertRefused(burnt.refusal);
        // One revocation for each token the chain issued.
        const issued = (await tokenHeadsFor(place.db, id)).length;
        const before = await pairCount(place.db);
        const owner = await captureConsole('warn', () => call(
            place.db, refreshing(session.refresh),
        ));
        assertStrictEquals(owner.result.status, 401);
        assertEquals(
            owner.calls.map((call) =>
                (call[1] as { reason?: string }).reason),
            [REUSE],
        );
        assertStrictEquals(await pairCount(place.db) - before, issued);
        jump(SECONDS_PER_HOUR * MS_PER_SECOND);
        const stolen = await captureConsole('warn', () => call(
            place.db, refreshing(burnt.refresh),
        ));
        assertStrictEquals(stolen.result.status, 401);
    },
));

Deno.test('a spent identity is refused through the listener',
    () => withNoonClock(async () => {
        const place = await placeOf('established');
        const member = await memberOf(place);
        const listener = await listenHttp({
            adapter: place.db,
            staticRoot: scratch(),
            port: 0,
            host: '127.0.0.1',
            log: () => {},
            clientAddress: 'socket',
            commit: TEST_COMMIT,
            mail: mailOf(
                new MemoryMailSender(alwaysSent),
                MAIL_TEST_ORIGIN,
                () => NOON,
            ),
        });
        try {
            const { result: refusal } = await captureConsole(
                'warn', async () => {
                    for (let sent = 0; sent < LISTENER_TRIES; sent++) {
                        const response = await fetch(
                            'http://127.0.0.1:' + listener.port
                                + '/api/organizations/'
                                + place.organization + '/ideas/'
                                + generateIdentifier(),
                            {
                                method: 'PUT',
                                headers: {
                                    'authorization':
                                        'Bearer ' + member.token,
                                    'content-type': 'application/json',
                                    'operation-id': generateIdentifier(),
                                },
                                body: JSON.stringify(ideaOf(
                                    'x'.repeat(EDGE_PADDING),
                                )),
                            },
                        );
                        if (response.status !== 201) {
                            return answerOf(response);
                        }
                        await response.body?.cancel();
                    }
                    throw new Error(
                        LISTENER_TRIES + ' ideas all landed',
                    );
                },
            );
            assertStrictEquals(refusal.status, 429);
            assert(refusal.retryAfter !== null);
            assertEquals(refusal.body, { error: WRITE_BUDGET_SPENT });
        } finally {
            await listener.close();
        }
    }));
