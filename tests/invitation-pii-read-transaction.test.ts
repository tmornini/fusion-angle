import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import type { DbAdapter, VisiblePair } from '../api/db.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import {
    getInvitationOnOrganizationNest,
    getOrganizationInvitations,
} from '../api/invitations-domain.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import type { Reader } from '../api/served-response.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { apiRequest } from './http-fixtures.ts';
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
    team_dimensions: { focus: 70 },
};

interface Boundary {
    open: number;
    generation: number;
    seatReads: number[];
    piiReads: number[];
    bodyReads: number[];
    profileReads: number[];
    profileBodyReads: number[];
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
    };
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
                    const head = await target.getHeadPair(path, name);
                    if (head === null || name !== PROFILE_DOCUMENT_NAME) {
                        return head;
                    }
                    return new Proxy(head, {
                        get(headTarget, headProp, headRecv) {
                            if (headProp === 'response') {
                                note.profileBodyReads.push(note.open);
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

function assertOutside(note: Boundary): void {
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
    assert(note.profileBodyReads.length > 0);
    for (const open of note.profileBodyReads) {
        assertStrictEquals(open, 0);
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
        invitee_name: 'Sarah',
        invitee_email: 'sarah@x.com',
        profile: PROFILE,
    });
}

// Sarah seated at Wayne, with PII and a profile Tony, an
// organization admin there, wrote through its route.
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
        const note = boundary();
        const watched = watchAdapter(db, note, true);
        const listed = await getOrganizationInvitations(
            watched, [WAYNE], SARAH, WAYNE, ['admin'],
        );
        assertOutside(note);
        assertStrictEquals(listed.kind, 'collection');
        if (listed.kind !== 'collection') return;
        assertJoined(listed.reader);
        const one = await getInvitationOnOrganizationNest(
            watched,
            [WAYNE, NAME],
            SARAH,
            WAYNE,
            ['admin'],
        );
        assertOutside(note);
        assertStrictEquals(one.kind, 'document');
        if (one.kind !== 'document') return;
        assertJoined(one.reader);
    },
);

Deno.test(
    'a member\'s organization invitation reads read no profile',
    async () => {
        const db = await seated();
        const note = boundary();
        const watched = watchAdapter(db, note, true);
        await getOrganizationInvitations(
            watched, [WAYNE], SARAH, WAYNE, ['member'],
        );
        await getInvitationOnOrganizationNest(
            watched, [WAYNE, NAME], SARAH, WAYNE, ['member'],
        );
        assert(note.seatReads.length > 0);
        assertEquals(note.profileReads, []);
    },
);
