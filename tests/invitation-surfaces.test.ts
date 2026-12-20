import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import type { DbAdapter } from '../api/db.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import { deliveriesPathOf } from '../api/invitations-domain.ts';
import { INVITATION_MAIL_LIMIT } from '../api/mail.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { PII_DOCUMENT_NAME, runStateWrite } from
    '../api/message-pair.ts';
import { getSentInvitations } from '../client/index.ts';
import {
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    nowUtc,
    SYSTEM_MEMBER_ID,
    type Id,
} from '../shared/types.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import {
    substituted,
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import { apiRequest, invitationLatched } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { inPageMailClient } from './in-page-facade.ts';
import { ledgerFields } from './ledger-row.ts';
import { acceptBodyOf } from './membership-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// An organization admin invites an address that names no
// identity, and one that names a person who signs in with a
// password. Every surface that admin can read answers the
// two alike, but for what must differ: each invitation's
// identity, its address, and the stamps the server took. A
// name on one and not the other would say that an account
// exists (spec decision 7).

// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const AT = '2026-02-01T00:00:00.000000Z';
const REVOKED_AT = '2026-02-01T00:00:01.000000Z';
const AGAIN_AT = '2026-02-01T00:00:02.000000Z';
const DECLINED_AT = '2026-02-01T00:00:03.000000Z';
const ACCEPTED_AT = '2026-02-01T00:00:04.000000Z';
const REMOVED_AT = '2026-02-01T00:00:05.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';

// Two addresses of one length, so a content-length says
// nothing of which was asked.
const NEW = 'new@example.com';
const ANN = 'ann@example.com';
const ANN_NAME = 'Ann Lee';

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiOf(name: string, email: string): Pii {
    return { name, email, phone: '', bio: '' };
}

type Place = {
    readonly organization: Id;
    readonly token: string;
};

type World = Place & {
    readonly db: MemoryDbAdapter;
    // The person who holds ANN and a live password.
    readonly ann: Id;
};

async function placeIn(db: DbAdapter): Promise<Place> {
    const organization = generateIdentifier();
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    return {
        organization,
        token: await organizationToken(ADMIN, organization),
    };
}

async function world(): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(
        db, ADMIN, piiOf('Admin', 'admin@example.com'),
    );
    const ann = generateIdentifier();
    await seedPersonIdentity(db, ann, piiOf(ANN_NAME, ANN));
    await seedIdentityCredential(
        db, ann, generateIdentifier(), {
            identity_id: ann,
            kind: 'password',
            status: 'set',
            at: SEATED_AT,
        },
        await testHashPassword('a passphrase of her own'),
    );
    return { db, ann, ...(await placeIn(db)) };
}

type Door = ReturnType<typeof mailHandler>;

function invitationsPath(place: Place): string {
    return '/organizations/' + place.organization + '/invitations/';
}

function invited(
    db: DbAdapter,
    door: Door,
    place: Place,
    email: string,
    at: string,
): Promise<Response> {
    return door.handle(db, apiRequest({
        method: 'POST',
        path: invitationsPath(place),
        token: place.token,
        body: { email, at, expiresAt: EXPIRES_AT },
    }));
}

// The invitation's identity, read from a 201 that the
// caller still compares whole.
async function identityOf(answer: Response): Promise<Id> {
    assertStrictEquals(answer.status, 201);
    const body = await answer.clone().json() as Record<string, unknown>;
    const identityId = body['identity_id'];
    assert(typeof identityId === 'string');
    return identityId;
}

function read(
    db: DbAdapter,
    place: Place,
    method: 'GET' | 'QUERY',
    path: string,
    body?: unknown,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method, path, token: place.token,
        ...(body === undefined ? {} : { body }),
    }));
}

async function moved(
    db: DbAdapter,
    path: string,
    token: string,
    body: Record<string, unknown>,
): Promise<void> {
    const answer = await handleRequest(db, await invitationLatched(
        db, apiRequest({ method: 'PUT', path, token, body }),
    ));
    assertStrictEquals(answer.status, 200, path);
    await answer.body?.cancel();
}

function revoked(
    db: DbAdapter,
    place: Place,
    name: string,
    at: string,
): Promise<void> {
    return moved(
        db, invitationsPath(place) + name, place.token,
        { state: 'revoked', at },
    );
}

async function declined(
    db: DbAdapter,
    place: Place,
    identityId: Id,
    at: string,
): Promise<void> {
    await moved(
        db,
        '/identities/' + identityId + '/invitations/'
            + membershipNameOf(place.organization, identityId),
        await organizationToken(identityId, place.organization),
        { state: 'declined', at },
    );
}

// The bodies of the delivery events landed for one
// invitation, as the ledger holds them.
async function deliveriesOf(
    db: DbAdapter,
    name: string,
): Promise<Record<string, unknown>[]> {
    return (await db.messagePairs.getCollectionHeadPairs(
        deliveriesPathOf(name),
    )).map((head) => bodyOf(head.response));
}

function partsOfWhole(whole: WholeAnswer): readonly WholeAnswer[] {
    assert(Array.isArray(whole.body), 'a collection answer');
    return whole.body;
}

function bodyOfWhole(whole: WholeAnswer): Record<string, unknown> {
    assert(typeof whole.body === 'string', 'a document answer');
    return JSON.parse(whole.body) as Record<string, unknown>;
}

// A row as the invitations view serves it, after the
// normalization: the stored membership, the identity's kind,
// and the live address. A pending row adds its latest
// delivery.
function invitationRow(
    place: Place,
    state: 'pending' | 'declined' | 'revoked',
    at: string,
): Record<string, unknown> {
    return {
        at,
        ...(state === 'pending' ? { expires_at: EXPIRES_AT } : {}),
        id: place.organization + ':<identity>',
        identity_id: '<identity>',
        identity_kind: 'person',
        identity_pii: 'held',
        invitee_email: '<email>',
        ...(state === 'pending'
            ? {
                latest_delivery: {
                    at: '<delivered-at>', outcome: 'sent',
                },
            }
            : {}),
        organization_id: place.organization,
        state,
        type: 'member',
    };
}

// The collection in `state` holds the two invitations, each
// part the same as the other once normalized, and each
// item GET answers as the other does.
async function assertViewsAlike(
    fx: World,
    named: ReadonlyMap<string, string>,
    names: readonly string[],
    state: 'pending' | 'declined' | 'revoked',
    at: string,
): Promise<void> {
    const listed = await wholeAnswerOf(await read(
        fx.db, fx, 'GET', invitationsPath(fx) + '?state=' + state,
    ), named);
    assertStrictEquals(listed.status, 200);
    const parts = partsOfWhole(listed);
    assertStrictEquals(parts.length, 2, state);
    assertEquals(parts[0], parts[1], state);
    assertEquals(
        bodyOfWhole(parts[0]!), invitationRow(fx, state, at), state,
    );
    const items: WholeAnswer[] = [];
    for (const name of names) {
        items.push(await wholeAnswerOf(await read(
            fx.db, fx, 'GET', invitationsPath(fx) + name,
        ), named));
    }
    assertStrictEquals(items[0]!.status, 200, state);
    assertEquals(items[0], items[1], state);
    assertEquals(
        bodyOfWhole(items[0]!), invitationRow(fx, state, at), state,
    );
}

// What each value that must differ stands for, the same on
// both sides: each identity, each address, and each stamp
// the server took for a delivery.
async function namedFor(
    db: DbAdapter,
    place: Place,
    identities: readonly Id[],
): Promise<Map<string, string>> {
    const named = new Map<string, string>([
        [NEW, '<email>'], [ANN, '<email>'],
    ]);
    for (const identityId of identities) {
        named.set(identityId, '<identity>');
        const name = membershipNameOf(place.organization, identityId);
        for (const event of await deliveriesOf(db, name)) {
            const at = event['at'];
            assert(typeof at === 'string');
            named.set(at, '<delivered-at>');
        }
    }
    return named;
}

Deno.test('every surface an organization admin reads says the'
    + ' same of a new address as of a person with a password',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    // The POST answers.
    const posted = [
        await invited(fx.db, door, fx, NEW, AT),
        await invited(fx.db, door, fx, ANN, AT),
    ];
    const identities = [
        await identityOf(posted[0]!), await identityOf(posted[1]!),
    ];
    assertStrictEquals(identities[1], fx.ann);
    await door.mail.supervisor.settled();
    const names = identities.map(
        (identityId) => membershipNameOf(fx.organization, identityId),
    );
    for (const name of names) {
        const events = await deliveriesOf(fx.db, name);
        assertStrictEquals(events.length, 1, name);
        assertEquals(Object.keys(events[0]!).sort(), ['at', 'outcome']);
        assertStrictEquals(events[0]!['outcome'], 'sent');
    }
    const named = await namedFor(fx.db, fx, identities);
    assertEquals(
        await wholeAnswerOf(posted[0]!, named),
        await wholeAnswerOf(posted[1]!, named),
    );
    // Pending: the collection, each item, latest_delivery.
    await assertViewsAlike(fx, named, names, 'pending', AT);
    // The view the invite dialog reports from.
    const { client } = inPageMailClient(fx.db);
    const sent = await getSentInvitations(
        client.requestContext(fx.token), 'pending',
    );
    const rows = sent.map((row) => JSON.parse(substituted(
        JSON.stringify(Object.fromEntries(Object.entries(row)
            .filter(([key]) => key !== 'message'))),
        named,
    )) as Record<string, unknown>);
    assertStrictEquals(rows.length, 2);
    assertEquals(rows[0], rows[1]);
    assertEquals(rows[0], {
        id: fx.organization + ':<identity>',
        organizationId: fx.organization,
        identityId: '<identity>',
        invitedAt: AT,
        state: 'pending',
        inviteeEmail: '<email>',
        latestDelivery: { at: '<delivered-at>', outcome: 'sent' },
        expiresAt: EXPIRES_AT,
    });
    // A search by the person's name, or by either address,
    // finds no invitation row: no search reaches the
    // invitations view's states.
    const searches: readonly (readonly [string, number])[] = [
        ['/organizations/' + fx.organization + '/memberships/', 204],
        ['/organizations/' + fx.organization
            + '/memberships/?state=removed', 204],
        ['/organizations/' + fx.organization
            + '/memberships/?state=pending', 400],
        [invitationsPath(fx), 405],
        ['/organizations/' + fx.organization, 204],
    ];
    for (const [path, status] of searches) {
        for (const q of [ANN_NAME, ANN, NEW]) {
            const answer = await read(fx.db, fx, 'QUERY', path, { q });
            assertStrictEquals(answer.status, status, path + ' ' + q);
            const text = await answer.text();
            for (const told of [...identities, ANN, NEW, ANN_NAME]) {
                assert(!text.includes(told), path + ' ' + q);
            }
        }
    }
    // Revoked.
    for (const name of names) {
        await revoked(fx.db, fx, name, REVOKED_AT);
    }
    await assertViewsAlike(fx, named, names, 'revoked', REVOKED_AT);
    // Declined: a fresh invitation each, which each declines.
    const again = [
        await invited(fx.db, door, fx, NEW, AGAIN_AT),
        await invited(fx.db, door, fx, ANN, AGAIN_AT),
    ];
    await door.mail.supervisor.settled();
    const renamed = await namedFor(fx.db, fx, identities);
    assertEquals(
        await wholeAnswerOf(again[0]!, renamed),
        await wholeAnswerOf(again[1]!, renamed),
    );
    for (const identityId of identities) {
        await declined(fx.db, fx, identityId, DECLINED_AT);
    }
    await assertViewsAlike(
        fx, renamed, names, 'declined', DECLINED_AT,
    );
});

Deno.test('the invitation counter\'s 429 says the same of a new'
    + ' address as of a person with a password', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const refusals: WholeAnswer[] = [];
    for (const email of [NEW, ANN]) {
        // A fresh organization each.
        const place = await placeIn(fx.db);
        for (let sent = 0; sent < INVITATION_MAIL_LIMIT; sent += 1) {
            const answer = await invited(
                fx.db, door, place, email, stampOf(2 * sent),
            );
            const identityId = await identityOf(answer);
            await answer.body?.cancel();
            await revoked(
                fx.db, place,
                membershipNameOf(place.organization, identityId),
                stampOf(2 * sent + 1),
            );
        }
        refusals.push(await wholeAnswerOf(await invited(
            fx.db, door, place, email,
            stampOf(2 * INVITATION_MAIL_LIMIT),
        ), new Map()));
    }
    await door.mail.supervisor.settled();
    assertStrictEquals(refusals[0]!.status, 429);
    assertEquals(bodyOfWhole(refusals[0]!), {
        error: 'too many invitations to that address',
    });
    assertEquals(refusals[0], refusals[1]);
});

// The i-th second of the invitations' day.
function stampOf(second: number): string {
    return '2026-02-01T00:00:'
        + String(second).padStart(2, '0') + '.000000Z';
}

Deno.test('the memberships view still joins the name, and a'
    + ' search there still finds the member by it', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const answer = await invited(fx.db, door, fx, ANN, AT);
    assertStrictEquals(await identityOf(answer), fx.ann);
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
    const name = membershipNameOf(fx.organization, fx.ann);
    await moved(
        fx.db,
        '/identities/' + fx.ann + '/invitations/' + name,
        await organizationToken(fx.ann, fx.organization),
        acceptBodyOf(ACCEPTED_AT),
    );
    const memberships = '/organizations/' + fx.organization
        + '/memberships/';
    const seat = (state: 'accepted' | 'removed', at: string) => ({
        at,
        id: name,
        identity_id: fx.ann,
        identity_kind: 'person',
        identity_pii: 'held',
        invitee_email: ANN,
        invitee_name: ANN_NAME,
        organization_id: fx.organization,
        state,
        type: 'member',
    });
    const seated = async (
        path: string,
    ): Promise<Record<string, unknown>[]> => {
        const whole = await wholeAnswerOf(
            await read(fx.db, fx, 'GET', path), new Map(),
        );
        return partsOfWhole(whole).map(bodyOfWhole)
            .filter((row) => row['identity_id'] === fx.ann);
    };
    const found = async (path: string): Promise<string[]> => {
        const whole = await wholeAnswerOf(await read(
            fx.db, fx, 'QUERY', path, { q: ANN_NAME },
        ), new Map());
        assertStrictEquals(whole.status, 200, path);
        return partsOfWhole(whole).map(bodyOfWhole)
            .map((row) => String(row['identity_id']));
    };
    assertEquals(
        await seated(memberships), [seat('accepted', ACCEPTED_AT)],
    );
    assertEquals(bodyOfWhole(await wholeAnswerOf(await read(
        fx.db, fx, 'GET', invitationsPath(fx) + name,
    ), new Map())), seat('accepted', ACCEPTED_AT));
    assertEquals(await found(memberships), [fx.ann]);
    await moved(
        fx.db, invitationsPath(fx) + name, fx.token,
        { state: 'removed', at: REMOVED_AT },
    );
    assertEquals(
        await seated(memberships + '?state=removed'),
        [seat('removed', REMOVED_AT)],
    );
    assertEquals(
        await found(memberships + '?state=removed'), [fx.ann],
    );
});

const REQUESTER = ADMIN;
const OPERATION = '0123456789ABCDEFGHIJKw';

function jsonResponse(body: Record<string, unknown>): string {
    const text = JSON.stringify(body);
    return 'HTTP/1.1 201 Created\r\n'
        + 'content-type: application/json\r\n'
        + 'content-length: ' + String(text.length)
        + '\r\n\r\n'
        + text;
}

// A delivery event as the ledger would hold one, at a stamp
// and under an id the test chooses.
async function landEvent(
    db: MemoryDbAdapter,
    name: string,
    id: Id,
    responseAt: string,
    body: Record<string, unknown>,
): Promise<void> {
    const path = deliveriesPathOf(name);
    await db.messagePairs.append(id, await ledgerFields({
        id,
        path,
        name: id,
        requester_identity_id: REQUESTER,
        method: 'PUT',
        response_at: responseAt,
        request: 'PUT ' + path + id + ' HTTP/1.1\r\n\r\n',
        response: jsonResponse(body),
        operation_id: OPERATION,
    }));
}

Deno.test('latest_delivery is the latest event by (response_at,'
    + ' id) and holds its at and outcome alone', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const answer = await invited(fx.db, door, fx, NEW, AT);
    const identityId = await identityOf(answer);
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
    const name = membershipNameOf(fx.organization, identityId);
    // Two events at one later stamp: the greater id is the
    // latest. Landed out of order, and the latest's own `at`
    // the earliest, so neither the landing order nor the
    // body's stamp decides.
    const [lesser, greater] = [
        generateIdentifier(), generateIdentifier(),
    ].sort(compareIdentifiers);
    const tied = '2099-01-01T00:00:02.000000Z';
    await landEvent(fx.db, name, greater!, tied, {
        at: '2030-01-01T00:00:00.000000Z', outcome: 'unreachable',
    });
    await landEvent(fx.db, name, generateIdentifier(),
        '2099-01-01T00:00:01.000000Z', {
            at: '2030-01-01T00:00:03.000000Z', outcome: 'sent',
        });
    await landEvent(fx.db, name, lesser!, tied, {
        at: '2030-01-01T00:00:01.000000Z', outcome: 'refused',
    });
    const latest = {
        at: '2030-01-01T00:00:00.000000Z', outcome: 'unreachable',
    };
    const listed = partsOfWhole(await wholeAnswerOf(await read(
        fx.db, fx, 'GET', invitationsPath(fx) + '?state=pending',
    ), new Map()));
    assertStrictEquals(listed.length, 1);
    assertEquals(bodyOfWhole(listed[0]!)['latest_delivery'], latest);
    assertEquals(bodyOfWhole(await wholeAnswerOf(await read(
        fx.db, fx, 'GET', invitationsPath(fx) + name,
    ), new Map()))['latest_delivery'], latest);
    const { client } = inPageMailClient(fx.db);
    const sent = await getSentInvitations(
        client.requestContext(fx.token), 'pending',
    );
    assertStrictEquals(sent.length, 1);
    assertEquals(
        (sent[0] as unknown as Record<string, unknown>)[
            'latestDelivery'
        ],
        latest,
    );
});

// The invitee's PII slot, replaced below the gate as a
// pre-freeze write or an operator's repair would leave it.
async function piiReplaced(
    db: DbAdapter,
    identityId: Id,
    next: Pii | 'removed',
): Promise<void> {
    const prefix = identityPrefixFor(identityId);
    const head = await db.messagePairs.getHead(
        prefix, PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('no PII to replace');
    const condition = { kind: 'in-order', head: head.id } as const;
    const answer = await runStateWrite(db, {
        kind: 'events',
        context: {
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            event: EVENT_FOR_NOBODY,
        },
        siblings: [next === 'removed'
            ? {
                method: 'DELETE',
                path: prefix,
                name: PII_DOCUMENT_NAME,
                condition,
            }
            : {
                method: 'PUT',
                path: prefix,
                name: PII_DOCUMENT_NAME,
                state: { ...next },
                condition,
            }],
    });
    assertStrictEquals(answer.outcome, 'land');
}

Deno.test('the address joined is the live one, and an invitee'
    + ' with none carries no address', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const answer = await invited(fx.db, door, fx, ANN, AT);
    await identityOf(answer);
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
    const name = membershipNameOf(fx.organization, fx.ann);
    const events = await deliveriesOf(fx.db, name);
    assertStrictEquals(events.length, 1);
    const row = (joined: Record<string, unknown>) => ({
        at: AT,
        expires_at: EXPIRES_AT,
        id: name,
        identity_id: fx.ann,
        identity_kind: 'person',
        ...joined,
        latest_delivery: events[0],
        organization_id: fx.organization,
        state: 'pending',
        type: 'member',
    });
    const served = async (): Promise<Record<string, unknown>[]> => {
        const listed = partsOfWhole(await wholeAnswerOf(await read(
            fx.db, fx, 'GET', invitationsPath(fx) + '?state=pending',
        ), new Map())).map(bodyOfWhole);
        const item = bodyOfWhole(await wholeAnswerOf(await read(
            fx.db, fx, 'GET', invitationsPath(fx) + name,
        ), new Map()));
        return [...listed, item];
    };
    const held = (email: string) =>
        row({ identity_pii: 'held', invitee_email: email });
    assertEquals(await served(), [held(ANN), held(ANN)]);
    const changed = 'ann.lee@example.org';
    await piiReplaced(fx.db, fx.ann, piiOf(ANN_NAME, changed));
    assertEquals(await served(), [held(changed), held(changed)]);
    // A live slot without an address is held all the same;
    // only a removed one is absent.
    await piiReplaced(fx.db, fx.ann, piiOf(ANN_NAME, ''));
    const bare = row({ identity_pii: 'held' });
    assertEquals(await served(), [bare, bare]);
    await piiReplaced(fx.db, fx.ann, 'removed');
    const absent = row({ identity_pii: 'absent' });
    assertEquals(await served(), [absent, absent]);
});
