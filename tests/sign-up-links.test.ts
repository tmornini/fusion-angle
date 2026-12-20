import {
    assert,
    assertEquals,
    assertNotEquals,
    assertNotStrictEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    hmacSigningKeyMaterial,
    mintAccessToken,
    TOKEN_AUDIENCE,
    verifyAccessToken,
} from '../api/access-token.ts';
import type { DbAdapter } from '../api/db.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    PII_DOCUMENT_NAME,
    runStateWrite,
    type StateSibling,
    type WriteAnswer,
} from '../api/message-pair.ts';
import {
    addressStandingOf,
    mintSignUpToken,
    SIGN_UP_ADDRESS_UNNORMALIZED,
    SIGN_UP_STAMP_UNREADABLE,
    SIGN_UP_LINK_LIFETIME_SECONDS,
    SIGN_UP_LINKS_PATH,
    signUpLinkIsUsed,
    usedSignUpLinkSibling,
    verifySignUpToken,
    type SignUpRefusal,
    type SignUpToken,
} from '../api/sign-up-links.ts';
import {
    base64UrlEncode,
    bytesToBase64Url,
} from '../shared/base64url.ts';
import { generateIdentifier, isIdentifier } from
    '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    decodeSignUpClaims,
    isSignUpAddress,
    SIGN_UP_AUDIENCE,
} from '../shared/sign-up-token-decode.ts';
import {
    MS_PER_SECOND,
    nowUtc,
    SECONDS_PER_DAY,
    SYSTEM_MEMBER_ID,
    type Id,
    type MembershipEntity,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { apiRequest } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedIdentityPii,
    seedIdentityProvider,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    landMemberPii,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// The sign-up link: a signed token stored nowhere, so its
// signature is all that stands between an address and an
// account. Its key is derived from the server's one secret
// and signs nothing else; its header is the one constant it
// mints; it lives a day, judged by the request's own stamp.
// What an address already is decides which mail it gets and
// whether a redemption may complete it.

const AT = '2026-12-17T12:00:00.000000Z';
const ADDRESS = 'stranger@example.com';
const HEADER = { alg: 'HS256', typ: 'sign-up+jwt' };
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const INVITATION_EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const ACCESS_LIFETIME_SECONDS = 15 * 60;

function epochSecondsOf(at: string): number {
    return Math.floor(Date.parse(at) / MS_PER_SECOND);
}

function refused(reason: SignUpRefusal): SignUpToken {
    return { kind: 'refused', reason };
}

function segmentsOf(token: string): [string, string, string] {
    const [header, claims, signature] = token.split('.');
    return [header!, claims!, signature!];
}

// The token with the middle character of one part changed
// to `replacement`, or to another letter when it is that.
function changedAt(
    token: string,
    part: number,
    replacement: string,
): string {
    const parts = segmentsOf(token);
    const segment = parts[part]!;
    const middle = Math.floor(segment.length / 2);
    const was = segment[middle]!;
    const now = was === replacement ? 'B' : replacement;
    parts[part] = segment.slice(0, middle) + now
        + segment.slice(middle + 1);
    return parts.join('.');
}

async function hmacSha(
    hash: 'SHA-256' | 'SHA-512',
    signingInput: string,
): Promise<string> {
    const key = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(hmacSigningKeyMaterial()),
        { name: 'HMAC', hash }, false, ['sign'],
    );
    const mac = await crypto.subtle.sign(
        'HMAC', key, new TextEncoder().encode(signingInput),
    );
    return bytesToBase64Url(new Uint8Array(mac));
}

Deno.test('a minted token verifies and carries its address',
async () => {
    const token = await mintSignUpToken(ADDRESS, AT);
    const [header] = segmentsOf(token);
    assertStrictEquals(header, base64UrlEncode(JSON.stringify(HEADER)));
    const verdict = await verifySignUpToken(token, AT);
    assert(verdict.kind === 'live', JSON.stringify(verdict));
    assertStrictEquals(verdict.email, ADDRESS);
    assert(isIdentifier(verdict.jti));
    assertStrictEquals(
        verdict.exp, epochSecondsOf(AT) + SECONDS_PER_DAY,
    );
    assertEquals(decodeSignUpClaims(token), {
        aud: SIGN_UP_AUDIENCE,
        email: ADDRESS,
        exp: verdict.exp,
        jti: verdict.jti,
    });
});

Deno.test('a token lives a day', async () => {
    assertStrictEquals(SIGN_UP_LINK_LIFETIME_SECONDS, SECONDS_PER_DAY);
    const token = await mintSignUpToken(ADDRESS, AT);
    const under = await verifySignUpToken(
        token, addUtcSeconds(AT, SECONDS_PER_DAY - 1),
    );
    assertStrictEquals(under.kind, 'live');
    assertEquals(
        await verifySignUpToken(
            token, addUtcSeconds(AT, SECONDS_PER_DAY),
        ),
        refused('expired'),
    );
});

Deno.test('a changed byte is refused', async () => {
    const token = await mintSignUpToken(ADDRESS, AT);
    const cases: [string, SignUpToken][] = [
        [changedAt(token, 0, 'A'), refused('malformed')],
        [changedAt(token, 1, 'A'), refused('bad-signature')],
        [changedAt(token, 2, 'A'), refused('bad-signature')],
        // A character no base64url holds.
        [changedAt(token, 2, '*'), refused('bad-signature')],
    ];
    for (const [changed, expected] of cases) {
        assertNotStrictEquals(changed, token);
        assertEquals(
            await verifySignUpToken(changed, AT), expected, changed,
        );
    }
});

Deno.test('an access token is no sign-up link, and the reverse',
async () => {
    const access = await mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: generateIdentifier(),
        roles: [],
        name: 'Ann',
        iat: epochSecondsOf(AT),
        ttlSeconds: ACCESS_LIFETIME_SECONDS,
        jti: generateIdentifier(),
    });
    assertStrictEquals(
        (await verifySignUpToken(access, AT)).kind, 'refused',
    );
    const signUp = await mintSignUpToken(ADDRESS, AT);
    assertEquals(
        await verifyAccessToken(signUp, epochSecondsOf(AT)),
        { valid: false, reason: 'bad signature' },
    );
});

Deno.test('a sign-up token signed with the access key is refused',
async () => {
    const [header, claims] = segmentsOf(
        await mintSignUpToken(ADDRESS, AT),
    );
    const signingInput = header + '.' + claims;
    const forged = signingInput + '.'
        + await hmacSha('SHA-256', signingInput);
    assertEquals(
        await verifySignUpToken(forged, AT),
        refused('bad-signature'),
    );
});

// Malformed and not bad-signature: the header is judged
// first, so no signature is ever checked under it.
Deno.test('another header is refused before its signature',
async () => {
    const [, claims] = segmentsOf(await mintSignUpToken(ADDRESS, AT));
    const none = base64UrlEncode(
        JSON.stringify({ alg: 'none', typ: HEADER.typ }),
    ) + '.' + claims + '.';
    assertEquals(
        await verifySignUpToken(none, AT), refused('malformed'),
    );
    const head512 = base64UrlEncode(
        JSON.stringify({ alg: 'HS512', typ: HEADER.typ }),
    );
    const signingInput = head512 + '.' + claims;
    const hs512 = signingInput + '.'
        + await hmacSha('SHA-512', signingInput);
    assertEquals(
        await verifySignUpToken(hs512, AT), refused('malformed'),
    );
});

// Addresses a link may not name: each is a mailbox that
// normalizedEmail would change. The last is 254 units, and
// its lowercase 255, one past what a mailbox may be.
const UNNORMALIZED: readonly string[] = [
    'Stranger@Example.com',
    ' stranger@example.com',
    'stranger@example.com ',
    '\u0130' + 'a'.repeat(241) + '@example.com',
];

// A token signed with the sign-up key, as mint signs one,
// over an address mint refuses: the key is HKDF-SHA-256 over
// the server's secret under the link's info string.
async function signedFor(email: string): Promise<string> {
    const base = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(hmacSigningKeyMaterial()),
        'HKDF', false, ['deriveKey'],
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: 'HKDF', hash: 'SHA-256',
            salt: new Uint8Array(),
            info: new TextEncoder().encode('fusion-angle sign-up link'),
        },
        base,
        { name: 'HMAC', hash: 'SHA-256', length: 256 },
        false, ['sign'],
    );
    const signingInput = base64UrlEncode(JSON.stringify(HEADER))
        + '.' + base64UrlEncode(JSON.stringify({
            aud: SIGN_UP_AUDIENCE,
            email,
            exp: epochSecondsOf(AT) + SECONDS_PER_DAY,
            jti: generateIdentifier(),
        }));
    const mac = await crypto.subtle.sign(
        'HMAC', key, new TextEncoder().encode(signingInput),
    );
    return signingInput + '.' + bytesToBase64Url(new Uint8Array(mac));
}

Deno.test('a link admits a normalized mailbox alone', () => {
    for (const email of UNNORMALIZED) {
        assert(!isSignUpAddress(email), email);
    }
    assert(isSignUpAddress(ADDRESS));
    assert(isSignUpAddress('walk@localhost'));
});

Deno.test('a signed link whose address is not normalized is'
    + ' malformed', async () => {
    const control = await verifySignUpToken(
        await signedFor(ADDRESS), AT,
    );
    assertStrictEquals(control.kind, 'live');
    for (const email of UNNORMALIZED) {
        assertEquals(
            await verifySignUpToken(await signedFor(email), AT),
            refused('malformed'),
            email,
        );
    }
});

// Mint refuses rather than normalizes: normalizing can
// lengthen a mailbox past a mailbox, and the door has judged
// the address it normalized before it mints.
Deno.test('mint refuses an address that is not normalized',
async () => {
    for (const email of UNNORMALIZED) {
        const error = await assertRejects(
            () => mintSignUpToken(email, AT),
            Error,
            SIGN_UP_ADDRESS_UNNORMALIZED,
        );
        assert(!error.message.includes(email.trim()));
    }
});

// A stamp that names no instant gives no expiry, and a link
// with none verify refuses: mint says so rather than mail a
// dead link.
Deno.test('mint refuses a stamp it cannot read', async () => {
    let minted: string | undefined;
    const error = await assertRejects(
        async () => {
            minted = await mintSignUpToken(ADDRESS, 'not a stamp');
        },
        Error,
        SIGN_UP_STAMP_UNREADABLE,
    );
    assertStrictEquals(minted, undefined);
    assert(!error.message.includes(ADDRESS));
});

Deno.test('two tokens for one address differ', async () => {
    const first = await mintSignUpToken(ADDRESS, AT);
    const second = await mintSignUpToken(ADDRESS, AT);
    assertNotEquals(first, second);
    assertNotEquals(
        decodeSignUpClaims(first)?.jti,
        decodeSignUpClaims(second)?.jti,
    );
});

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

// One statement of siblings, below every gate.
function stated(
    db: DbAdapter,
    siblings: readonly [StateSibling, ...StateSibling[]],
): Promise<WriteAnswer> {
    return runStateWrite(db, {
        kind: 'events',
        context: {
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            event: EVENT_FOR_NOBODY,
        },
        siblings,
    });
}

function piiOf(email: string): {
    name: string; email: string; phone: string; bio: string;
} {
    return { name: 'Ann', email, phone: '', bio: '' };
}

async function personHolding(
    db: DbAdapter,
    email: string,
): Promise<Id> {
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, piiOf(email));
    return id;
}

async function passwordOf(
    db: DbAdapter,
    identityId: Id,
    credentialId: Id,
    status: 'set' | 'revoked',
): Promise<void> {
    await seedIdentityCredential(db, identityId, credentialId, {
        identity_id: identityId,
        kind: 'password',
        status,
        at: nowUtc(),
    });
}

async function piiHeadIdOf(db: DbAdapter, identityId: Id): Promise<Id> {
    const head = await db.messagePairs.getHead(
        identityPrefixFor(identityId), PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('no PII head');
    return head.id;
}

// An invitation to an address no identity holds, through
// the door an organization admin uses.
async function invited(db: DbAdapter, email: string): Promise<Id> {
    const organization = generateIdentifier();
    await seedPersonIdentity(db, ADMIN, piiOf('admin@example.com'));
    await seedSeat(db, organization, ADMIN, 'admin');
    const door = mailHandler(alwaysSent);
    const answer = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + organization + '/invitations/',
        token: await organizationToken(ADMIN, organization),
        body: { email, at: AT, expiresAt: INVITATION_EXPIRES_AT },
    }));
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    await door.mail.supervisor.settled();
    return membership.identity_id;
}

Deno.test('an address stands free, unclaimed, or with an account',
async () => {
    const db = await freshDb();
    assertEquals(
        await addressStandingOf(db, 'nobody@example.com'),
        { kind: 'free' },
    );

    // A tombstone whose seat's member PII still holds the
    // address: written, so the address is free.
    const removed = await personHolding(db, 'removed@example.com');
    const removedAt = generateIdentifier();
    await seedSeat(db, removedAt, removed, 'member');
    await landMemberPii(db, removedAt, removed, piiOf('removed@example.com'));
    const removal = await stated(db, [{
        method: 'DELETE',
        path: identityPrefixFor(removed),
        name: PII_DOCUMENT_NAME,
        condition: {
            kind: 'in-order', head: await piiHeadIdOf(db, removed),
        },
    }]);
    assertStrictEquals(removal.outcome, 'land');
    assertEquals(
        await addressStandingOf(db, 'removed@example.com'),
        { kind: 'free' },
    );

    const pending = await invited(db, 'invited@example.com');
    assertEquals(
        await addressStandingOf(db, 'invited@example.com'),
        { kind: 'unclaimed', identityId: pending },
    );

    const unwritten = await seedUnwrittenInvitee(
        db, generateIdentifier(), 'unwritten@example.com', AT,
    );
    assertEquals(
        await addressStandingOf(db, 'unwritten@example.com'),
        { kind: 'unclaimed', identityId: unwritten },
    );

    const held = await personHolding(db, 'held@example.com');
    await seedIdentityProvider(db, held, generateIdentifier(), {
        identity_id: held,
        provider: 'google',
        provider_subject: 'sub-held',
        action: 'linked',
        at: '2026-01-01T00:00:00.000000Z',
    });

    const withPassword = await personHolding(db, 'set@example.com');
    await passwordOf(db, withPassword, generateIdentifier(), 'set');

    const revoked = await personHolding(db, 'revoked@example.com');
    const onlyPassword = generateIdentifier();
    await passwordOf(db, revoked, onlyPassword, 'set');
    await passwordOf(db, revoked, onlyPassword, 'revoked');

    const seated = await personHolding(db, 'seated@example.com');
    await seedSeat(db, generateIdentifier(), seated, 'member');

    const service = generateIdentifier();
    await seedServiceIdentity(db, service);
    await seedIdentityPii(db, service, piiOf('bot@example.com'));

    for (const email of [
        'held@example.com', 'set@example.com', 'revoked@example.com',
        'seated@example.com', 'bot@example.com',
    ]) {
        assertEquals(
            await addressStandingOf(db, email),
            { kind: 'account' },
            email,
        );
    }
});

Deno.test('a link is used once its mark lands, and lands once',
async () => {
    const db = await freshDb();
    const token = await mintSignUpToken(ADDRESS, AT);
    const verdict = await verifySignUpToken(token, AT);
    assert(verdict.kind === 'live');
    assertStrictEquals(await signUpLinkIsUsed(db, verdict.jti), false);
    const mark = usedSignUpLinkSibling(verdict.jti, verdict.exp);
    assertEquals(mark, {
        method: 'PUT',
        path: SIGN_UP_LINKS_PATH,
        name: verdict.jti,
        state: { exp: verdict.exp },
        condition: { kind: 'genesis', declarer: 'handler' },
    });
    assertStrictEquals((await stated(db, [mark])).outcome, 'land');
    assertStrictEquals(await signUpLinkIsUsed(db, verdict.jti), true);
    assertStrictEquals(
        (await stated(db, [mark])).outcome, 'stale',
    );
});
