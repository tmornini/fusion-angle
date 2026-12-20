import {
    assert,
    assertEquals,
    assertNotEquals,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import type { DbAdapter, VisiblePair } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import { ORGANIZATIONS_PATH } from '../api/organization-hold.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import {
    ACCEPT_PII,
    acceptBodyOf,
    acceptBodyWith,
    landMemberPii,
    landMembership,
} from './membership-fixtures.ts';
import {
    apiRequest,
    invitationLatched,
} from './http-fixtures.ts';
import {
    organizationRow,
    seedOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import {
    claimToken,
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import {
    attemptFor,
    formWriteMessagePair,
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runWrite,
} from '../api/message-pair.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    membershipNameOf,
    parsedMembershipName,
} from '../shared/membership-name.ts';
import { nowUtc, SYSTEM_MEMBER_ID } from '../shared/types.ts';

const AT = '2020-01-01T00:00:00.000000Z';
const EXPIRED = '2020-06-01T00:00:00.000000Z';
const OPEN = '2099-01-01T00:00:00.000000Z';
const ANSWERED_AT = '2026-10-09T00:00:00.000000Z';
const PROMOTED_AT = '2026-10-09T00:00:01.000000Z';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const PEPPER = generateIdentifier();
const DAVE = generateIdentifier();
const MARCUS = generateIdentifier();
const DAVE_EMAIL = 'dave@x.com';
const MARCUS_EMAIL = 'marcus@wayne.com';
const PEPPER_EMAIL = 'pepper@stark.com';
// An address no identity holds until an invitation names it.
const RHODEY_EMAIL = 'rhodey@new.com';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})/;
const NOUNS = ['organization', 'inviter'] as const;
type Noun = typeof NOUNS[number];

async function seedWorld(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedOrganizationDocument(db, STARK, 'Stark Industries');
    await seedOrganizationDocument(db, WAYNE, 'Wayne Enterprises');
    await seedPersonIdentity(db, TONY, {
        name: 'Tony Stark',
        email: 'tony@stark.com',
        phone: '',
        bio: '',
    });
    await seedPersonIdentity(db, PEPPER, {
        name: 'Pepper Potts',
        email: PEPPER_EMAIL,
        phone: '',
        bio: '',
    });
    await seedPersonIdentity(db, DAVE, {
        name: 'Dave',
        email: DAVE_EMAIL,
        phone: '',
        bio: '',
    });
    await seedPersonIdentity(db, MARCUS, {
        name: 'Marcus',
        email: MARCUS_EMAIL,
        phone: '',
        bio: '',
    });
    await seedSeat(db, STARK, TONY, 'admin', AT);
    await seedSeat(db, WAYNE, TONY, 'admin', AT);
    await seedSeat(db, STARK, PEPPER, 'admin', AT);
    await seedSeat(db, WAYNE, MARCUS, 'member', AT);
    for (const organization of [STARK, WAYNE]) {
        await landMemberPii(db, organization, TONY, {
            name: 'Tony Stark',
            email: 'tony@stark.com',
            phone: '',
            bio: '',
        });
    }
    await landMemberPii(db, STARK, PEPPER, {
        name: 'Pepper Potts',
        email: PEPPER_EMAIL,
        phone: '',
        bio: '',
    });
    return db;
}

function starkAdminToken(sub: string): Promise<string> {
    return claimToken({
        sub,
        organization: STARK,
        organizations: [STARK],
        roles: ['admin:' + STARK],
    });
}

function pepperToken(): Promise<string> {
    return starkAdminToken(PEPPER);
}

function daveToken(): Promise<string> {
    return reachableToken(DAVE, []);
}

async function invite(
    db: MemoryDbAdapter,
    organization: string,
    token: string,
    email: string,
    expiresAt = OPEN,
): Promise<string> {
    const res = await mailHandler(alwaysSent).handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + organization + '/invitations/',
        token,
        body: { email, at: AT, expiresAt },
    }));
    assertStrictEquals(res.status, 201);
    const body = await res.json() as { id: string };
    return body.id;
}

async function transition(
    db: MemoryDbAdapter,
    path: string,
    token: string,
    state: string,
): Promise<void> {
    const res = await handleRequest(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT',
            path,
            token,
            body: state === 'accepted'
                ? acceptBodyOf(ANSWERED_AT)
                : { state, at: ANSWERED_AT },
        }),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
}

function identityNest(identity: string, name: string): string {
    return '/identities/' + identity + '/invitations/' + name;
}

function organizationNest(organization: string, name: string): string {
    return '/organizations/' + organization + '/invitations/' + name;
}

function nameRead(
    db: DbAdapter,
    token: string,
    identity: string,
    name: string,
    noun: Noun,
    init?: {
        readonly method: string;
        readonly body?: unknown;
    },
): Promise<Response> {
    const path = identityNest(identity, name) + '/' + noun;
    return handleRequest(db, init === undefined
        ? apiRequest({ method: 'GET', path, token })
        : apiRequest({ ...init, path, token }));
}

async function starkHead(db: MemoryDbAdapter): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        ORGANIZATIONS_PATH, STARK,
    );
    assert(head);
    return head;
}

// The member PII head of `identity`'s Stark seat.
async function piiHead(
    db: MemoryDbAdapter,
    identity: string,
): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(membershipNameOf(STARK, identity)),
        PII_DOCUMENT_NAME,
    );
    assert(head);
    return head;
}

async function assertMiss(
    res: Response,
    name: string,
): Promise<void> {
    assertStrictEquals(res.status, 404);
    assertStringIncludes(
        await res.text(), 'Not found: invitations/' + name,
    );
}

// The ledger seats no one at an organization without its
// genesis row, so only a store that loses the organization's
// head can hold an invitation to an organization with none.
function losingOrganizationHead(
    db: DbAdapter,
    organization: string,
): DbAdapter {
    return new Proxy(db, {
        get(target, prop, receiver) {
            if (prop === 'readTransaction') {
                return <R>(fn: (view: DbAdapter) => Promise<R>) =>
                    target.readTransaction((view) =>
                        fn(losingOrganizationHead(view, organization)));
            }
            if (prop === 'messagePairs') {
                return losingHeadPair(target.messagePairs, organization);
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

function losingHeadPair(
    pairs: DbAdapter['messagePairs'],
    organization: string,
): DbAdapter['messagePairs'] {
    return new Proxy(pairs, {
        get(target, prop, receiver) {
            if (prop === 'getHeadPair') {
                return (path: string, name: string) =>
                    path === ORGANIZATIONS_PATH && name === organization
                        ? Promise.resolve(null)
                        : target.getHeadPair(path, name);
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// The DELETE seedOrganizationDocument would form for its PUT:
// organizations/:id offers no DELETE door.
async function seedOrganizationDeletion(
    db: MemoryDbAdapter,
    id: string,
): Promise<void> {
    const pair = await formWriteMessagePair({
        method: 'DELETE',
        pathname: '/organizations/' + id,
        routePattern: 'organizations/:id',
        routeSegments: ['organizations', ':id'],
        pathSegments: ['organizations', id],
        headerFields: [],
        body: undefined,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: undefined,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([pair]), [pair]);
}

async function putStark(
    db: MemoryDbAdapter,
    body: Record<string, unknown>,
): Promise<void> {
    const token = await organizationToken(TONY, STARK);
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: '/organizations/' + STARK, token,
    }));
    assertStrictEquals(got.status, 200);
    const etag = got.headers.get('etag');
    assert(etag);
    await got.body?.cancel();
    const put = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + STARK,
        token,
        body,
        headers: { 'If-Match': etag },
    }));
    assertStrictEquals(put.status, 200);
    await put.body?.cancel();
}

Deno.test('a seatless invitee reads its organization', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const head = await starkHead(db);
    const res = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(res.status, 200);
    assertStrictEquals(res.headers.get('etag'), '"' + head.id + '"');
    assertStrictEquals(
        res.headers.get('requester-identity-id'),
        head.requester_identity_id,
    );
    assert(res.headers.get('operation-id'));
    assert(res.headers.get('response-at'));
    assert(res.headers.get('last-modified'));
    assertEquals(
        await res.json(), { id: STARK, name: 'Stark Industries' },
    );
});

Deno.test('a settled invitation names nothing', async () => {
    for (const noun of NOUNS) {
        for (const settle of ['accepted', 'declined']) {
            const db = await seedWorld();
            const name = await invite(
                db, STARK, await pepperToken(), DAVE_EMAIL,
            );
            await transition(
                db, identityNest(DAVE, name), await daveToken(),
                settle,
            );
            await assertMiss(await nameRead(
                db, await daveToken(), DAVE, name, noun,
            ), name);
        }
        const revokedDb = await seedWorld();
        const revoked = await invite(
            revokedDb, STARK, await pepperToken(), DAVE_EMAIL,
        );
        await transition(
            revokedDb, organizationNest(STARK, revoked),
            await pepperToken(), 'revoked',
        );
        await assertMiss(await nameRead(
            revokedDb, await daveToken(), DAVE, revoked, noun,
        ), revoked);
        const removedDb = await seedWorld();
        const removed = await invite(
            removedDb, STARK, await pepperToken(), DAVE_EMAIL,
        );
        await transition(
            removedDb, identityNest(DAVE, removed),
            await daveToken(), 'accepted',
        );
        await transition(
            removedDb, organizationNest(STARK, removed),
            await pepperToken(), 'removed',
        );
        await assertMiss(await nameRead(
            removedDb, await daveToken(), DAVE, removed, noun,
        ), removed);
    }
});

Deno.test('an expired invitation names nothing, its open twin'
    + ' does', async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        const expired = await invite(
            db, STARK, await pepperToken(), DAVE_EMAIL, EXPIRED,
        );
        const open = await invite(
            db, WAYNE, await organizationToken(TONY, WAYNE),
            DAVE_EMAIL, OPEN,
        );
        await assertMiss(await nameRead(
            db, await daveToken(), DAVE, expired, noun,
        ), expired);
        const res = await nameRead(
            db, await daveToken(), DAVE, open, noun,
        );
        assertStrictEquals(res.status, 200);
        await res.body?.cancel();
    }
});

Deno.test('another identity\'s path is 403', async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        const daves = await invite(
            db, STARK, await pepperToken(), DAVE_EMAIL,
        );
        const marcuses = await invite(
            db, STARK, await pepperToken(), MARCUS_EMAIL,
        );
        const fenced = await nameRead(
            db, await organizationToken(MARCUS, WAYNE),
            DAVE, daves, noun,
        );
        assertStrictEquals(fenced.status, 403);
        assertEquals(await fenced.json(), {
            error: 'forbidden: GET ' + identityNest(DAVE, daves)
                + '/' + noun + ' names an identity outside this'
                + ' organization',
        });
        const coMember = await nameRead(
            db, await organizationToken(TONY, WAYNE),
            MARCUS, marcuses, noun,
        );
        assertStrictEquals(coMember.status, 403);
        assertStringIncludes(
            await coMember.text(), 'only the invitee',
        );
    }
});

Deno.test('a membership id with a foreign identity half is 404',
async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        await invite(db, STARK, await pepperToken(), MARCUS_EMAIL);
        const foreign = membershipNameOf(STARK, MARCUS);
        const res = await nameRead(
            db, await daveToken(), DAVE, foreign, noun,
        );
        assertStrictEquals(res.status, 404);
        assertEquals(await res.json(), {
            error: 'Not found: ' + identityNest(DAVE, foreign)
                + '/' + noun,
        });
        // An unmatched path prints the same body, so the route
        // must be shown to match a name of DAVE's own.
        const own = membershipNameOf(WAYNE, DAVE);
        await assertMiss(await nameRead(
            db, await daveToken(), DAVE, own, noun,
        ), own);
    }
});

Deno.test('an invitation never written names nothing', async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        const name = membershipNameOf(WAYNE, DAVE);
        await assertMiss(await nameRead(
            db, await daveToken(), DAVE, name, noun,
        ), name);
    }
});

Deno.test('a renamed organization answers its new name and tag',
async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const before = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(before.status, 200);
    await before.body?.cancel();
    await putStark(db, organizationRow('Stark Enterprises'));
    const after = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(after.status, 200);
    assertNotEquals(
        after.headers.get('etag'), before.headers.get('etag'),
    );
    assertEquals(
        await after.json(), { id: STARK, name: 'Stark Enterprises' },
    );
});

Deno.test('an organization\'s hidden edit keeps the body and moves'
    + ' the tag', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const before = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(before.status, 200);
    const beforeBody = await before.json();
    await putStark(db, {
        ...organizationRow('Stark Industries'),
        domain: 'stark.com',
    });
    const head = await starkHead(db);
    const after = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(after.status, 200);
    assertStrictEquals(after.headers.get('etag'), '"' + head.id + '"');
    assertNotEquals(
        after.headers.get('etag'), before.headers.get('etag'),
    );
    assertNotEquals(
        after.headers.get('response-at'),
        before.headers.get('response-at'),
    );
    assertStrictEquals(
        after.headers.get('last-modified'),
        imfFixdate(head.response_at),
    );
    assertEquals(await after.json(), beforeBody);
});

Deno.test('an absent organization head is the store\'s bug',
async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const token = await daveToken();
    const { result: res, calls } = await captureConsole(
        'error', () => nameRead(
            losingOrganizationHead(db, STARK), token, DAVE, name,
            'organization',
        ),
    );
    assertStrictEquals(res.status, 500);
    assertEquals(await res.json(), { error: 'internal error' });
    assertStrictEquals(calls.length, 1);
    const [event, , error] = calls[0]!;
    assertStrictEquals(event, 'request failed');
    assertStrictEquals(
        (error as Error).message, 'no organization head for ' + name,
    );
});

Deno.test('a deleted organization head answers 410', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await seedOrganizationDeletion(db, STARK);
    const res = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(res.status, 410);
    assertStringIncludes(
        await res.text(), 'Gone: organization/' + name,
    );
});

// The organization's door to `identity`'s Stark member PII.
function memberPiiPath(identity: string): string {
    return organizationNest(STARK, membershipNameOf(STARK, identity))
        + '/' + PII_DOCUMENT_NAME;
}

async function assertInviterNamed(
    res: Response,
    inviter: string,
    name: string,
): Promise<void> {
    assertStrictEquals(res.status, 200);
    assertEquals(await res.json(), { id: inviter, name });
}

Deno.test('the invitee reads who invites them', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const head = await piiHead(db, PEPPER);
    const res = await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    );
    assertStrictEquals(res.status, 200);
    assertStrictEquals(res.headers.get('etag'), '"' + head.id + '"');
    assertStrictEquals(
        res.headers.get('requester-identity-id'),
        head.requester_identity_id,
    );
    assert(res.headers.get('operation-id'));
    assert(res.headers.get('response-at'));
    assert(res.headers.get('last-modified'));
    assertEquals(
        await res.json(), { id: PEPPER, name: 'Pepper Potts' },
    );
});

Deno.test('a bio edit keeps the body and moves the tag', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const before = await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    );
    assertStrictEquals(before.status, 200);
    const beforeBody = await before.json();
    const edited = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: memberPiiPath(PEPPER),
        token: await pepperToken(),
        body: {
            name: 'Pepper Potts',
            email: PEPPER_EMAIL,
            phone: '',
            bio: 'edited',
        },
        headers: {
            'If-Match': '"' + (await piiHead(db, PEPPER)).id + '"',
        },
    }));
    assertStrictEquals(edited.status, 200);
    await edited.body?.cancel();
    const head = await piiHead(db, PEPPER);
    const after = await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    );
    assertStrictEquals(after.status, 200);
    assertStrictEquals(after.headers.get('etag'), '"' + head.id + '"');
    assertNotEquals(
        after.headers.get('etag'), before.headers.get('etag'),
    );
    assertNotEquals(
        after.headers.get('response-at'),
        before.headers.get('response-at'),
    );
    assertStrictEquals(
        after.headers.get('last-modified'),
        imfFixdate(head.response_at),
    );
    assertEquals(await after.json(), beforeBody);
});

Deno.test('an inviter\'s removed details answer 410', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const erased = await handleRequest(db, apiRequest({
        method: 'DELETE', path: memberPiiPath(PEPPER),
        token: await pepperToken(),
    }));
    assertStrictEquals(erased.status, 204);
    await assertInviterGone(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
    const organization = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(organization.status, 200);
    await organization.body?.cancel();
});

Deno.test('an inviter with no details answers 404', async () => {
    const db = await seedWorld();
    const happy = generateIdentifier();
    await seedSeat(db, STARK, happy, 'admin', AT);
    const name = await invite(
        db, STARK, await starkAdminToken(happy), DAVE_EMAIL,
    );
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

async function rewriteSeat(
    db: MemoryDbAdapter,
    identity: string,
    body: Record<string, unknown>,
): Promise<void> {
    const res = await handleRequest(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT',
            path: organizationNest(
                STARK, membershipNameOf(STARK, identity),
            ),
            token: await organizationToken(TONY, STARK),
            body,
        }),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
}

Deno.test('a demoted or removed inviter is still named', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await rewriteSeat(db, PEPPER, {
        state: 'accepted', type: 'member', at: ANSWERED_AT,
    });
    await assertInviterNamed(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), PEPPER, 'Pepper Potts');
    await rewriteSeat(db, PEPPER, {
        state: 'removed', at: '2026-10-09T00:00:01.000000Z',
    });
    await assertInviterNamed(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), PEPPER, 'Pepper Potts');
});

async function assertInviterMissing(
    res: Response,
    name: string,
): Promise<void> {
    assertStrictEquals(res.status, 404);
    assertEquals(await res.json(), { error: 'Not found: inviter/' + name });
}

// G3: an inviter is named only while their seat in the
// inviting organization is accepted or removed. Each state a
// re-invitation leaves Pepper's seat in, short of her accept,
// leaves her unnamed, whatever its document holds.
Deno.test('a removed inviter invited again is named once they accept',
async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const read = async () => nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    );
    await rewriteSeat(db, PEPPER, {
        state: 'removed', at: ANSWERED_AT,
    });
    const tony = await organizationToken(TONY, STARK);
    const pepper = await reachableToken(PEPPER, []);
    const seat = await invite(db, STARK, tony, PEPPER_EMAIL);
    assertStrictEquals(seat, membershipNameOf(STARK, PEPPER));
    await assertInviterMissing(await read(), name);
    await transition(db, identityNest(PEPPER, seat), pepper, 'declined');
    await assertInviterMissing(await read(), name);
    await invite(db, STARK, tony, PEPPER_EMAIL);
    await transition(db, organizationNest(STARK, seat), tony, 'revoked');
    await assertInviterMissing(await read(), name);
    const erased = await handleRequest(db, apiRequest({
        method: 'DELETE',
        path: identityNest(PEPPER, seat) + '/' + PII_DOCUMENT_NAME,
        token: pepper,
    }));
    assertStrictEquals(erased.status, 204);
    await assertInviterMissing(await read(), name);
    await invite(db, STARK, tony, PEPPER_EMAIL);
    const accepted = await handleRequest(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT',
            path: identityNest(PEPPER, seat),
            token: pepper,
            body: acceptBodyWith(ANSWERED_AT, {
                name: 'Virginia Potts',
                email: PEPPER_EMAIL,
                phone: '',
                bio: '',
            }),
        }),
    ));
    assertStrictEquals(accepted.status, 200);
    await accepted.body?.cancel();
    await assertInviterNamed(await read(), PEPPER, 'Virginia Potts');
});

// H1: a removed seat whose document is the pending-era one an
// invitation writes serves the invitee no name, empty or not.
Deno.test('an inviter whose removed seat holds the pending-era'
+ ' document answers 404', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await landMembership(db, STARK, PEPPER, 'removed', 'admin', AT);
    await landMemberPii(db, STARK, PEPPER, {
        name: '', email: PEPPER_EMAIL, phone: '', bio: '',
    });
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

async function assertInviterGone(
    res: Response,
    name: string,
): Promise<void> {
    assertStrictEquals(res.status, 410);
    assertEquals(await res.json(), { error: 'Gone: inviter/' + name });
}

// G3: a declined seat's own DELETE lands, and its removal
// is no more the invitee's to learn of than its details.
Deno.test('an inviter who declined and removed her details answers'
+ ' 404', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await rewriteSeat(db, PEPPER, {
        state: 'removed', at: ANSWERED_AT,
    });
    const pepper = await reachableToken(PEPPER, []);
    const seat = await invite(
        db, STARK, await organizationToken(TONY, STARK), PEPPER_EMAIL,
    );
    await transition(db, identityNest(PEPPER, seat), pepper, 'declined');
    const erased = await handleRequest(db, apiRequest({
        method: 'DELETE',
        path: identityNest(PEPPER, seat) + '/' + PII_DOCUMENT_NAME,
        token: pepper,
    }));
    assertStrictEquals(erased.status, 204);
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

// G3: no door writes named details to a declined or revoked
// seat; were one to, the read would still not name her.
async function assertNamedDetailsUnserved(
    state: 'declined' | 'revoked',
): Promise<void> {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await landMembership(db, STARK, PEPPER, state, 'admin', AT);
    await landMemberPii(db, STARK, PEPPER, {
        name: 'Virginia Potts', email: PEPPER_EMAIL, phone: '',
        bio: '',
    });
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
}

Deno.test('an inviter whose declined seat holds named details'
+ ' answers 404', async () => {
    await assertNamedDetailsUnserved('declined');
});

Deno.test('an inviter whose revoked seat holds named details'
+ ' answers 404', async () => {
    await assertNamedDetailsUnserved('revoked');
});

// A bearer naming a Stark organization admin with no seat
// behind it: the product mints none, but its invitation is
// the door's own.
Deno.test('an inviter with no seat there answers 404', async () => {
    const db = await seedWorld();
    const unseated = generateIdentifier();
    const name = await invite(
        db, STARK, await starkAdminToken(unseated), DAVE_EMAIL,
    );
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

Deno.test('an inviter whose removed seat has no details answers 404',
async () => {
    const db = await seedWorld();
    const happy = generateIdentifier();
    await seedSeat(db, STARK, happy, 'admin', AT);
    const name = await invite(
        db, STARK, await starkAdminToken(happy), DAVE_EMAIL,
    );
    await rewriteSeat(db, happy, { state: 'removed', at: ANSWERED_AT });
    await assertInviterMissing(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

Deno.test('an inviter whose removed seat\'s details were removed'
+ ' answers 410', async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    await rewriteSeat(db, PEPPER, {
        state: 'removed', at: ANSWERED_AT,
    });
    const erased = await handleRequest(db, apiRequest({
        method: 'DELETE', path: memberPiiPath(PEPPER),
        token: await organizationToken(TONY, STARK),
    }));
    assertStrictEquals(erased.status, 204);
    await assertInviterGone(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), name);
});

// The identity an invitation minted: its name's second half.
function inviteeOf(name: string): string {
    const parsed = parsedMembershipName(name);
    assert(parsed);
    return parsed.identityId;
}

// A pending invitee takes their Stark seat, and Tony makes
// them an organization admin.
async function seatAsAdmin(
    db: MemoryDbAdapter,
    identity: string,
    name: string,
): Promise<void> {
    await transition(
        db, identityNest(identity, name),
        await reachableToken(identity, []), 'accepted',
    );
    await rewriteSeat(db, identity, {
        state: 'accepted', type: 'admin', at: PROMOTED_AT,
    });
}

// An inviter an invitation minted is named by the member PII
// their accept sent.
Deno.test('an inviter minted by an invitation is named', async () => {
    const db = await seedWorld();
    const minted = await invite(
        db, STARK, await organizationToken(TONY, STARK), RHODEY_EMAIL,
    );
    const rhodey = inviteeOf(minted);
    await seatAsAdmin(db, rhodey, minted);
    const name = await invite(
        db, STARK, await starkAdminToken(rhodey), DAVE_EMAIL,
    );
    await assertInviterNamed(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), rhodey, ACCEPT_PII.name);
    const organization = await nameRead(
        db, await daveToken(), DAVE, name, 'organization',
    );
    assertStrictEquals(organization.status, 200);
    await organization.body?.cancel();
});

// 'James Rhodes' is his identity PII's, which the read never
// serves.
Deno.test('an inviter\'s first password leaves the name their accept'
+ ' sent', async () => {
    const db = await seedWorld();
    const door = mailHandler(alwaysSent);
    const invited = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/invitations/',
        token: await organizationToken(TONY, STARK),
        body: { email: RHODEY_EMAIL, at: AT, expiresAt: OPEN },
    }));
    assertStrictEquals(invited.status, 201);
    const minted = (await invited.json() as { id: string }).id;
    const rhodey = inviteeOf(minted);
    const mailed = door.sender.messages[0];
    assert(mailed);
    const ticket = LINK_TOKEN.exec(mailed.text)?.[1];
    assert(ticket);
    const redeemed = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/authentication/authorize',
        headers: {
            authorization: basicAuthorization(
                ticket, 'a passphrase of his own',
            ),
        },
        body: {
            method: 'set-password',
            client_id: 'web-app',
            code_challenge: bytesToBase64Url(
                await sha256Bytes('pkce-verifier-invitation-names'),
            ),
            code_challenge_method: 'S256',
            name: 'James Rhodes',
        },
    }));
    assertStrictEquals(redeemed.status, 200);
    await redeemed.body?.cancel();
    await seatAsAdmin(db, rhodey, minted);
    const identityPii = await db.messagePairs.getHeadPair(
        identityPrefixFor(rhodey), PII_DOCUMENT_NAME,
    );
    assert(identityPii);
    assertStrictEquals(
        bodyOf(identityPii.response)['name'], 'James Rhodes',
    );
    const name = await invite(
        db, STARK, await starkAdminToken(rhodey), DAVE_EMAIL,
    );
    await assertInviterNamed(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), rhodey, ACCEPT_PII.name);
});

Deno.test('a resend by a second organization admin names the first',
async () => {
    const db = await seedWorld();
    const name = await invite(
        db, STARK, await pepperToken(), DAVE_EMAIL,
    );
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    assert(head);
    const door = mailHandler(alwaysSent);
    const resent = await door.handle(db, apiRequest({
        method: 'POST',
        path: organizationNest(STARK, name) + '/deliveries/',
        token: await organizationToken(TONY, STARK),
        body: { at: ANSWERED_AT },
        headers: { 'If-Match': '"' + head.id + '"' },
    }));
    await door.mail.supervisor.settled();
    assertStrictEquals(resent.status, 201);
    await resent.body?.cancel();
    await assertInviterNamed(await nameRead(
        db, await daveToken(), DAVE, name, 'inviter',
    ), PEPPER, 'Pepper Potts');
});

async function assertStatus(
    res: Promise<Response>,
    status: number,
): Promise<void> {
    const answered = await res;
    assertStrictEquals(answered.status, status);
    await answered.body?.cancel();
}

Deno.test('the name reads take no write, per caller',
async () => {
    const query = { method: 'QUERY', body: { q: 'x' } };
    for (const noun of NOUNS) {
        const db = await seedWorld();
        const daves = await invite(
            db, STARK, await pepperToken(), DAVE_EMAIL,
        );
        const dave = await daveToken();
        await assertStatus(nameRead(
            db, dave, DAVE, daves, noun, { method: 'PUT', body: {} },
        ), 405);
        await assertStatus(nameRead(
            db, dave, DAVE, daves, noun, { method: 'PUT' },
        ), 400);
        await assertStatus(nameRead(
            db, dave, DAVE, daves, noun, { method: 'DELETE' },
        ), 405);
        await assertStatus(nameRead(
            db, dave, DAVE, daves, noun, query,
        ), 405);
        const marcuses = await invite(
            db, STARK, await pepperToken(), MARCUS_EMAIL,
        );
        const marcus = await organizationToken(MARCUS, WAYNE);
        await assertStatus(nameRead(
            db, marcus, MARCUS, marcuses, noun,
            { method: 'PUT', body: {} },
        ), 405);
        await assertStatus(nameRead(
            db, marcus, MARCUS, marcuses, noun, { method: 'DELETE' },
        ), 403);
        await assertStatus(nameRead(
            db, marcus, MARCUS, marcuses, noun, query,
        ), 403);
        const peppers = await invite(
            db, WAYNE, await organizationToken(TONY, WAYNE),
            PEPPER_EMAIL,
        );
        const pepper = await pepperToken();
        await assertStatus(nameRead(
            db, pepper, PEPPER, peppers, noun,
            { method: 'PUT', body: {} },
        ), 405);
        await assertStatus(nameRead(
            db, pepper, PEPPER, peppers, noun, { method: 'DELETE' },
        ), 405);
        await assertStatus(nameRead(
            db, pepper, PEPPER, peppers, noun, query,
        ), 405);
    }
});

Deno.test('a stale flat token reaches the name reads',
async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        const stale = await reachableToken(DAVE, []);
        const starks = await invite(
            db, STARK, await pepperToken(), DAVE_EMAIL,
        );
        const waynes = await invite(
            db, WAYNE, await organizationToken(TONY, WAYNE),
            DAVE_EMAIL,
        );
        await transition(
            db, identityNest(DAVE, waynes), stale, 'accepted',
        );
        const res = await nameRead(db, stale, DAVE, starks, noun);
        assertStrictEquals(res.status, 200);
        await res.body?.cancel();
    }
});

Deno.test('a removed member re-invited reads on the seated path',
async () => {
    for (const noun of NOUNS) {
        const db = await seedWorld();
        await seedSeat(db, STARK, MARCUS, 'member', AT);
        const seated = await organizationToken(MARCUS, STARK);
        const name = membershipNameOf(STARK, MARCUS);
        await transition(
            db, organizationNest(STARK, name), await pepperToken(),
            'removed',
        );
        assertStrictEquals(
            await invite(db, STARK, await pepperToken(), MARCUS_EMAIL),
            name,
        );
        const res = await nameRead(db, seated, MARCUS, name, noun);
        assertStrictEquals(res.status, 200);
        await res.body?.cancel();
    }
});
