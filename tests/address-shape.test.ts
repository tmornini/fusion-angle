import {
    assert,
    assertEquals,
    assertFalse,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { PASSWORD_TICKET_REQUEST_REFUSED } from
    '../api/forgot-password.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    attemptFor,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { postIdentityPiiDocumentOp } from '../api/routes.ts';
import { ADDRESS_MALFORMED } from '../api/validators.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { isMailbox, MAX_MAILBOX_LENGTH } from '../shared/mailbox.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import {
    nowUtc,
    SYSTEM_MEMBER_ID,
    ValidationError,
} from '../shared/types.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { apiRequest, framedRequest } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedIdentityPii,
} from './identity-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { DEV_TOKEN, organizationToken } from './token-fixtures.ts';

// A stored address has a mailbox's shape, so no gate that
// writes or accepts one lets a space, a control character,
// or a mark that structures an address list reach a To
// line. The empty address stays the no-address value.

const AT = '2026-01-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
// The caller's own slot. The fence admits self.
const SELF = 'XXZruirZyAOoRpNxaDnpSA';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const HELD = 'ann@example.com';

const DOMAIN = '@example.com';
const LONGEST = 'a'.repeat(MAX_MAILBOX_LENGTH - DOMAIN.length)
    + DOMAIN;

const MAILBOXES: readonly string[] = [
    HELD,
    'walk@localhost',
    'a.b+c_d-e@x-y.example',
    "o'neil@example.com",
    'j\u00fcrgen@example.com',
    LONGEST,
];

// Each mark that structures an address list or quotes
// within one (RFC 5322 §3.2.3), in the local part and in
// the domain.
const MARKS = [',', ';', ':', '<', '>', '"', '(', ')', '[', ']', '\\'];

const NO_MAILBOXES: readonly string[] = [
    '',
    'ann',
    '@example.com',
    'ann@',
    'ann@example@com',
    'a b@example.com',
    'ann@exam ple.com',
    ' ann@example.com',
    'ann@example.com ',
    'ann@example.com\n',
    'ann@example.com\r\nBcc: mallory@example.com',
    'ann\t@example.com',
    'ann\u0000@example.com',
    'ann\u007f@example.com',
    'ann\u0085@example.com',
    'ann\u00a0@example.com',
    'ann\u2028@example.com',
    'a' + LONGEST,
    '"ann lee"@example.com',
    'ann@[127.0.0.1]',
    ...MARKS.map((mark) => 'an' + mark + 'n@example.com'),
    ...MARKS.map((mark) => 'ann@exam' + mark + 'ple.com'),
];

// What a gate that normalizes first still refuses.
const REFUSED_AT_A_GATE: readonly string[] = [
    'ann',
    'ann@example.com\r\nBcc: mallory@example.com',
    'ann@example.com, mallory@example.com',
    'Ann Lee <ann@example.com>',
    'a' + LONGEST,
];

function piiOf(email: string) {
    return { name: 'Ann', email, phone: '', bio: '' };
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

async function assertMalformed(answer: Response): Promise<void> {
    assertStrictEquals(answer.status, 400);
    assertEquals(await answer.json(), { error: ADDRESS_MALFORMED });
}

Deno.test('a mailbox has one @, text on each side, and no'
    + ' space, control character, or list mark', () => {
    for (const address of MAILBOXES) {
        assert(isMailbox(address), JSON.stringify(address));
    }
    for (const address of NO_MAILBOXES) {
        assertFalse(isMailbox(address), JSON.stringify(address));
    }
    assertStrictEquals(LONGEST.length, MAX_MAILBOX_LENGTH);
});

// The refusal repeats nothing of the address.
Deno.test('a PII PUT whose address is no mailbox is 400 and'
    + ' stores nothing', async () => {
    const db = await freshDb();
    await seedIdentityPii(db, SELF, piiOf(HELD));
    const before = (await ownerPairsOf(db)).length;
    for (const email of REFUSED_AT_A_GATE) {
        await assertMalformed(await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/identities/' + SELF + '/pii',
            token: DEV_TOKEN,
            body: piiOf(email),
        })));
    }
    assertStrictEquals((await ownerPairsOf(db)).length, before);
});

// The seed lands each address through this op, so the seed
// is no way around the gate.
Deno.test('the PII write the seed shares refuses an address'
    + ' that is no mailbox, and takes the empty one', async () => {
    const db = await freshDb();
    for (const email of REFUSED_AT_A_GATE) {
        await assertRejects(
            () => postIdentityPiiDocumentOp(
                db, SELF, piiOf(email), SELF, undefined,
            ),
            ValidationError,
            ADDRESS_MALFORMED,
        );
    }
    assertStrictEquals(
        (await postIdentityPiiDocumentOp(
            db, SELF, piiOf(''), SELF, undefined,
        )).email,
        '',
    );
});

// Stage 2 retires this door; T2.6 deletes this case with it.
Deno.test('the members statement refuses an address that is no'
    + ' mailbox and stores nothing', async () => {
    const db = await freshDb();
    const before = (await ownerPairsOf(db)).length;
    for (const email of REFUSED_AT_A_GATE) {
        await assertMalformed(await handleRequest(db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/memberships/',
            token: await organizationToken(),
            body: {
                id: generateIdentifier(),
                kind: 'human',
                membership: { type: 'member', at: AT },
                identity: {
                    title: '', department: '',
                    strengths: [], team_dimensions: {},
                },
                pii: piiOf(email),
            },
        })));
    }
    assertStrictEquals((await ownerPairsOf(db)).length, before);
});

Deno.test('an invitation to an address that is no mailbox is 400'
    + ' and stores nothing', async () => {
    const db = await freshDb();
    const before = (await ownerPairsOf(db)).length;
    for (const email of REFUSED_AT_A_GATE) {
        await assertMalformed(await handleRequest(db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/invitations/',
            token: await organizationToken(),
            body: { email, at: AT, expiresAt: EXPIRES_AT },
        })));
    }
    assertStrictEquals((await ownerPairsOf(db)).length, before);
});

// The door's one 400, whatever is wrong with the body.
Deno.test('forgot password refuses an address that is no mailbox'
    + ' with its one 400, and starts no work', async () => {
    const db = await freshDb();
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const before = (await ownerPairsOf(db)).length;
    for (const email of REFUSED_AT_A_GATE) {
        const answer = await handle(db, apiRequest({
            method: 'POST',
            path: '/authentication/password-tickets/',
            body: { email },
        }));
        assertStrictEquals(answer.status, 400);
        assertEquals(await answer.json(), {
            error: PASSWORD_TICKET_REQUEST_REFUSED,
        });
    }
    await mail.supervisor.settled();
    assertEquals(sender.messages, []);
    assertStrictEquals((await ownerPairsOf(db)).length, before);
});

// A PII pair landed below every gate: what a build before
// the shape rule stored. The response body is formed here,
// so no validator of this build judges the address.
async function landStoredPii(
    db: MemoryDbAdapter,
    id: string,
    pii: ReturnType<typeof piiOf>,
): Promise<void> {
    const pair = await formWriteMessagePair({
        method: 'PUT',
        pathname: '/identities/' + id + '/pii',
        routePattern: 'identities/:id/pii',
        routeSegments: ['identities', ':id', 'pii'],
        pathSegments: ['identities', id, 'pii'],
        headerFields: [],
        body: pii,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: undefined,
        responseBody: { id, ...pii },
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([pair]), [pair]);
}

const PASSWORD = 's3cret-password-ok';

async function signInAt(
    db: MemoryDbAdapter,
    username: string,
): Promise<Response> {
    return handleRequest(db, framedRequest(
        'http://localhost/authentication/authorize', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(username, PASSWORD),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: bytesToBase64Url(
                    await sha256Bytes('pkce-verifier-test'),
                ),
                code_challenge_method: 'S256',
            }),
        },
    ));
}

// The gates judge a write; the read of a stored row is never
// judged. An address stored before the shape rule still
// reads, and its person still signs in with it.
Deno.test('a stored address the shape refuses still reads and'
    + ' still signs in', async () => {
    const db = await freshDb();
    const stored = 'ann,lee@example.com';
    assertFalse(isMailbox(stored));
    await landStoredPii(db, SELF, piiOf(stored));
    await seedIdentityCredential(
        db, SELF, generateIdentifier(), {
            identity_id: SELF, kind: 'password',
            status: 'set', at: AT,
        },
        await testHashPassword(PASSWORD),
    );
    const read = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + SELF + '/pii',
        token: DEV_TOKEN,
    }));
    assertStrictEquals(read.status, 200);
    assertStrictEquals((await read.json()).email, stored);
    const signedIn = await signInAt(db, stored);
    assertStrictEquals(signedIn.status, 200);
    assert(
        signedIn.headers.get('authentication-info')
            ?.includes('code="'),
    );
    await signedIn.body?.cancel();
});
