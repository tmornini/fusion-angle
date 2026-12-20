import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import type {
    CollectionHeadRead,
    DbAdapter,
    VisiblePair,
} from '../api/db.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import {
    deliveriesPathOf,
    getInvitationOnOrganizationNest,
    getOrganizationInvitations,
} from '../api/invitations-domain.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import type { Reader } from '../api/served-response.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import type { MemberPiiBody } from '../shared/types.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { apiRequest } from './http-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { landMemberPii } from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// Organization invitation reads take each seat's PII
// history and profile head inside the seat transaction,
// then validate after that transaction returns.
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const SARAH = 'toccYYkLEABmlbpHJalgtQ';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const NAME = membershipNameOf(WAYNE, SARAH);
const PROFILE = {
    title: 'Analyst',
    department: 'Finance',
    strengths: ['Modeling'],
};
const MEMBER_PII: MemberPiiBody = {
    name: 'Sarah',
    email: 'sarah@x.com',
    phone: '+1 555 0100',
    bio: 'Models.',
};

interface Boundary {
    open: number;
    generation: number;
    seatReads: number[];
    piiReads: number[];
    bodyReads: number[];
    profileReads: number[];
    profileBodyReads: number[];
    // Each delivery read: the transaction it ran in, and
    // the paths it asked for.
    deliveryReads: { open: number; paths: string[] }[];
    deliveryBodyReads: number[];
}

function boundary(): Boundary {
    return {
        open: 0,
        generation: 0,
        seatReads: [],
        piiReads: [],
        bodyReads: [],
        profileReads: [],
        profileBodyReads: [],
        deliveryReads: [],
        deliveryBodyReads: [],
    };
}

function noteBodyReads(
    rows: readonly VisiblePair[],
    reads: number[],
    note: Boundary,
): VisiblePair[] {
    return rows.map((row) => new Proxy(row, {
        get(rowTarget, rowProp, rowRecv) {
            if (rowProp === 'response') {
                reads.push(note.open);
            }
            return Reflect.get(rowTarget, rowProp, rowRecv);
        },
    }));
}

function isDeliveries(path: string): boolean {
    return path.startsWith(MEMBERSHIPS_PATH)
        && path.endsWith('/deliveries/');
}

function watchPairs(
    pairs: DbAdapter['messagePairs'],
    note: Boundary,
): DbAdapter['messagePairs'] {
    return new Proxy(pairs, {
        get(target, prop, receiver) {
            if (prop === 'getDocumentHistory') {
                return async (
                    path: string,
                    name: string,
                ): Promise<VisiblePair[]> => {
                    if (name === PII_DOCUMENT_NAME) {
                        note.piiReads.push(note.open);
                    }
                    const rows = await target
                        .getDocumentHistory(path, name);
                    if (name !== PII_DOCUMENT_NAME) {
                        return rows;
                    }
                    return rows.map((row) => new Proxy(row, {
                        get(rowTarget, rowProp, rowRecv) {
                            if (rowProp === 'response') {
                                note.bodyReads.push(note.open);
                            }
                            return Reflect.get(
                                rowTarget, rowProp, rowRecv,
                            );
                        },
                    }));
                };
            }
            if (prop === 'getCollectionHeadPairsBatch') {
                return async (
                    reads: readonly CollectionHeadRead[],
                ): Promise<VisiblePair[][]> => {
                    const paths = reads.map((read) => read.path);
                    const delivered = paths.some(isDeliveries);
                    if (delivered) {
                        note.deliveryReads.push({
                            open: note.open, paths,
                        });
                    }
                    const answers = await target
                        .getCollectionHeadPairsBatch(reads);
                    return delivered
                        ? answers.map((rows) => noteBodyReads(
                            rows, note.deliveryBodyReads, note,
                        ))
                        : answers;
                };
            }
            if (prop === 'getCollectionHeadPairs') {
                return async (
                    path: string,
                ): Promise<VisiblePair[]> => {
                    if (isDeliveries(path)) {
                        note.deliveryReads.push({
                            open: note.open, paths: [path],
                        });
                    }
                    const rows = await target
                        .getCollectionHeadPairs(path);
                    return isDeliveries(path)
                        ? noteBodyReads(
                            rows, note.deliveryBodyReads, note,
                        )
                        : rows;
                };
            }
            if (prop === 'getCollectionHeadPairsContaining') {
                return (
                    path: string,
                    contains: Readonly<Record<string, string>>,
                ) => {
                    if (path === MEMBERSHIPS_PATH) {
                        note.seatReads.push(note.open);
                    }
                    return target
                        .getCollectionHeadPairsContaining(
                            path, contains,
                        );
                };
            }
            if (prop === 'getHeadPair') {
                return async (
                    path: string,
                    name: string,
                ): Promise<VisiblePair | null> => {
                    if (path === MEMBERSHIPS_PATH) {
                        note.seatReads.push(note.open);
                    }
                    if (name === PROFILE_DOCUMENT_NAME) {
                        note.profileReads.push(note.open);
                    }
                    if (name === PII_DOCUMENT_NAME) {
                        note.piiReads.push(note.open);
                    }
                    const head = await target.getHeadPair(path, name);
                    if (
                        head === null
                        || (name !== PROFILE_DOCUMENT_NAME
                            && name !== PII_DOCUMENT_NAME)
                    ) {
                        return head;
                    }
                    const bodyReads = name === PROFILE_DOCUMENT_NAME
                        ? note.profileBodyReads
                        : note.bodyReads;
                    return new Proxy(head, {
                        get(headTarget, headProp, headRecv) {
                            if (headProp === 'response') {
                                bodyReads.push(note.open);
                            }
                            return Reflect.get(
                                headTarget, headProp, headRecv,
                            );
                        },
                    });
                };
            }
            const value = Reflect.get(
                target, prop, receiver,
            );
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

function watchAdapter(
    inner: DbAdapter,
    note: Boundary,
    track: boolean,
): DbAdapter {
    return new Proxy(inner, {
        get(target, prop, receiver) {
            if (prop === 'readTransaction') {
                return function readTransaction<R>(
                    fn: (view: DbAdapter) => Promise<R>,
                ): Promise<R> {
                    const run = (view: DbAdapter) =>
                        fn(watchAdapter(view, note, false));
                    if (!track) {
                        return target.readTransaction(run);
                    }
                    const mine = ++note.generation;
                    note.open = mine;
                    return Promise.resolve(
                        target.readTransaction(run),
                    ).finally(() => {
                        if (note.open === mine) {
                            note.open = 0;
                        }
                    });
                };
            }
            if (prop === 'messagePairs') {
                return watchPairs(
                    target.messagePairs, note,
                );
            }
            const value = Reflect.get(
                target, prop, receiver,
            );
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// Whether the read seats hold a profile to decode: a
// pending invitation holds none, so its profile head reads
// null and nothing is decoded.
type ProfilesRead = 'decoded' | 'none stored';

function assertOutside(note: Boundary, profiles: ProfilesRead): void {
    assert(note.seatReads.length > 0);
    assert(note.piiReads.length > 0);
    const seat = note.seatReads[0];
    assert(seat !== undefined && seat !== 0);
    for (const open of note.seatReads) {
        assertStrictEquals(open, seat);
    }
    for (const open of note.piiReads) {
        assertStrictEquals(open, seat);
    }
    assert(note.profileReads.length > 0);
    for (const open of note.profileReads) {
        assertStrictEquals(open, seat);
    }
    assert(note.bodyReads.length > 0);
    for (const open of note.bodyReads) {
        assertStrictEquals(open, 0);
    }
    if (profiles === 'decoded') {
        assert(note.profileBodyReads.length > 0);
        for (const open of note.profileBodyReads) {
            assertStrictEquals(open, 0);
        }
    } else {
        assertEquals(note.profileBodyReads, []);
    }
    note.seatReads.length = 0;
    note.piiReads.length = 0;
    note.bodyReads.length = 0;
    note.profileReads.length = 0;
    note.profileBodyReads.length = 0;
}

function assertJoined(reader: Reader): void {
    assertStrictEquals(reader.sees, 'joined');
    if (reader.sees !== 'joined') return;
    assertEquals(reader.joined.get(NAME), {
        identity_kind: 'person',
        pii: MEMBER_PII,
        profile: PROFILE,
    });
}

// Sarah seated at Wayne, with PII, the seat's member PII,
// and a profile Tony, an organization admin there, wrote
// through its route.
async function seated(): Promise<DbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, SARAH, {
        name: 'Sarah',
        email: 'sarah@x.com',
        phone: '',
        bio: '',
    });
    await seedSeat(db, WAYNE, SARAH, 'member');
    await landMemberPii(db, WAYNE, SARAH, MEMBER_PII);
    await seedSeat(db, WAYNE, TONY, 'admin');
    const written = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + WAYNE + '/invitations/'
            + NAME + '/profile',
        token: await organizationToken(TONY, WAYNE),
        body: PROFILE,
        headers: { 'If-None-Match': '*' },
    }));
    assertStrictEquals(written.status, 201);
    await written.body?.cancel();
    return db;
}

Deno.test(
    'organization invitation reads validate PII and the'
        + ' profile outside the seat transaction',
    async () => {
        const db = await seated();
        for (const roles of [['admin'], ['member']]) {
            const note = boundary();
            const watched = watchAdapter(db, note, true);
            const listed = await getOrganizationInvitations(
                watched, [WAYNE], SARAH, WAYNE, roles,
            );
            assertOutside(note, 'decoded');
            assertStrictEquals(listed.kind, 'collection');
            if (listed.kind !== 'collection') return;
            assertJoined(listed.reader);
            const one = await getInvitationOnOrganizationNest(
                watched,
                [WAYNE, NAME],
                SARAH,
                WAYNE,
                roles,
            );
            assertOutside(note, 'decoded');
            assertStrictEquals(one.kind, 'document');
            if (one.kind !== 'document') return;
            assertJoined(one.reader);
        }
    },
);

// Two pending invitations from WAYNE's organization admin,
// each delivered once.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const BRUCE = 'yb2tYrZbH0ql2pJwGzzpMA';
const SARAH_ADDRESS = 'sarah@x.com';
const BRUCE_ADDRESS = 'bruce@x.com';

async function pendingTwo(): Promise<DbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, ADMIN, {
        name: 'Tony', email: 'tony@x.com', phone: '', bio: '',
    });
    await seedSeat(db, WAYNE, ADMIN, 'admin');
    await seedPersonIdentity(db, SARAH, {
        name: 'Sarah', email: 'sarah@x.com', phone: '', bio: '',
    });
    await seedPersonIdentity(db, BRUCE, {
        name: 'Bruce', email: 'bruce@x.com', phone: '', bio: '',
    });
    const door = mailHandler(alwaysSent);
    const token = await organizationToken(ADMIN, WAYNE);
    for (const email of [SARAH_ADDRESS, BRUCE_ADDRESS]) {
        const answer = await door.handle(db, apiRequest({
            method: 'POST',
            path: '/organizations/' + WAYNE + '/invitations/',
            token,
            body: {
                email,
                at: '2026-02-01T00:00:00.000000Z',
                expiresAt: '2099-12-31T00:00:00.000000Z',
            },
        }));
        assertStrictEquals(answer.status, 201);
        await answer.body?.cancel();
    }
    await door.mail.supervisor.settled();
    return db;
}

// One read of the delivery events, for every pending row at
// once, in the seat transaction; their bodies decode after
// it returns.
function assertDeliveriesOnce(
    note: Boundary,
    names: readonly string[],
): void {
    const seat = note.seatReads[0];
    assert(seat !== undefined && seat !== 0);
    assertEquals(
        note.deliveryReads.map(({ open, paths }) => ({
            open, paths: [...paths].sort(),
        })),
        [{
            open: seat,
            paths: names.map((name) => deliveriesPathOf(name)).sort(),
        }],
    );
    assert(note.deliveryBodyReads.length > 0);
    for (const open of note.deliveryBodyReads) {
        assertStrictEquals(open, 0);
    }
    note.deliveryReads.length = 0;
    note.deliveryBodyReads.length = 0;
}

function assertDelivered(
    reader: Reader,
    name: string,
    address: string,
): void {
    assertStrictEquals(reader.sees, 'joined');
    if (reader.sees !== 'joined') return;
    const joined = reader.joined.get(name);
    assert(joined !== undefined);
    assertEquals(Object.keys(joined).sort(), [
        'identity_kind', 'latest_delivery', 'pii',
    ]);
    assertEquals(joined['pii'], {
        name: '', email: address, phone: '', bio: '',
    });
}

Deno.test(
    'the pending view reads its delivery events once, in the'
        + ' seat transaction, and decodes them after',
    async () => {
        const db = await pendingTwo();
        const names = [
            NAME, membershipNameOf(WAYNE, BRUCE),
        ];
        const note = boundary();
        const watched = watchAdapter(db, note, true);
        const listed = await getOrganizationInvitations(
            watched, [WAYNE], ADMIN, WAYNE, ['admin'],
            { kind: 'state', state: 'pending' },
        );
        assertDeliveriesOnce(note, names);
        assertOutside(note, 'none stored');
        assertStrictEquals(listed.kind, 'collection');
        if (listed.kind !== 'collection') return;
        assertDelivered(listed.reader, names[0]!, SARAH_ADDRESS);
        assertDelivered(listed.reader, names[1]!, BRUCE_ADDRESS);
        const one = await getInvitationOnOrganizationNest(
            watched, [WAYNE, NAME], ADMIN, WAYNE, ['admin'],
        );
        assertDeliveriesOnce(note, [NAME]);
        assertOutside(note, 'none stored');
        assertStrictEquals(one.kind, 'document');
        if (one.kind !== 'document') return;
        assertDelivered(one.reader, NAME, SARAH_ADDRESS);
    },
);
