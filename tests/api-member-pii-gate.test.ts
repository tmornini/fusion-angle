import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    mintAccessToken,
    TOKEN_AUDIENCE,
} from '../api/access-token.ts';
import { handleRequest } from '../api/api.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter } from '../api/db.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import type { Id, MemberPiiBody } from '../shared/types.ts';
import {
    callLogBackend,
    type LoggedCall,
} from './fixtures/call-log-backend.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import { apiRequest } from './http-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';

// The person's door answers its own person alone: every
// other caller, an organization admin of the seat's own
// organization among them, is one 403, the same whoever
// sends it, before anything of the person is read.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const THIRD = generateIdentifier();
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
// A plain member of Wayne alone.
const WAYNE_MEMBER = generateIdentifier();
// A plain member of a third organization alone.
const THIRD_MEMBER = generateIdentifier();
// Seated nowhere.
const OUTSIDER = generateIdentifier();
// A service seated at Stark.
const SERVICE = generateIdentifier();
const AT = '2026-04-01T00:00:00.000000Z';
const VERBS = ['GET', 'PUT', 'DELETE'] as const;

const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};
const CREATE = { 'If-None-Match': '*' };

function doorOf(identity: Id, organization: Id): string {
    return '/identities/' + identity + '/invitations/'
        + membershipNameOf(organization, identity) + '/pii';
}

function own(organization: Id): string {
    return doorOf(PERSON, organization);
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

function tagOf(pair: { readonly id: string }): string {
    return '"' + pair.id + '"';
}

type World = {
    readonly db: BackedDbAdapter;
    readonly calls: () => readonly LoggedCall[];
};

// Stark, Wayne, and a third organization; Tony an
// organization admin at Stark and at Wayne; Sarah a plain
// member at Stark; a service at Stark; a plain member at
// Wayne and one at the third; PERSON a person; every call
// the backend takes, logged.
async function world(): Promise<World> {
    const log = callLogBackend(new MemoryStorageBackend());
    const db = new BackedDbAdapter(log.backend, async () => {});
    await db.postSchemaCreation();
    await seedSeat(db, STARK, TONY, 'admin');
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedSeat(db, STARK, SARAH, 'member');
    await seedServiceIdentity(db, SERVICE);
    await seedSeat(db, STARK, SERVICE, 'member');
    await seedSeat(db, WAYNE, WAYNE_MEMBER, 'member');
    await seedSeat(db, THIRD, THIRD_MEMBER, 'member');
    await seedPersonIdentity(db, PERSON, {
        name: 'Ada King', email: MEMBER_BODY.email,
        phone: '', bio: '',
    });
    return { db, calls: () => log.calls() };
}

// Every caller who is not PERSON, each by what it is.
async function strangers(): Promise<readonly [string, string][]> {
    return [
        ['Sarah', await organizationToken(SARAH, STARK)],
        ['a plain member of Wayne',
            await organizationToken(WAYNE_MEMBER, WAYNE)],
        ['Tony at Stark', await organizationToken(TONY, STARK)],
        ['Tony at Wayne', await organizationToken(TONY, WAYNE)],
        ['a member of a third organization',
            await organizationToken(THIRD_MEMBER, THIRD)],
        ['a caller seated nowhere', await reachableToken(OUTSIDER, [])],
        // A service's token names no password credential.
        ['a service at Stark', await mintAccessToken({
            aud: TOKEN_AUDIENCE,
            sub: SERVICE,
            roles: ['member:' + STARK],
            name: 'CI bot',
            organization: STARK,
            organizations: [STARK],
            iat: 1_700_000_000, ttlSeconds: 10_000_000_000,
            jti: 'service-' + SERVICE,
        })],
    ];
}

function send(
    db: DbAdapter,
    method: string,
    path: string,
    token: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method, path, token,
        ...(body !== undefined ? { body } : {}),
        ...(headers !== undefined ? { headers } : {}),
    }));
}

// One request per verb, each formed so that nothing but the
// refusal under test stands between it and the document.
function sendVerb(
    db: DbAdapter,
    verb: typeof VERBS[number],
    path: string,
    token: string,
): Promise<Response> {
    if (verb === 'PUT') {
        return send(db, verb, path, token, MEMBER_BODY, CREATE);
    }
    return send(db, verb, path, token);
}

async function assertRefused(
    response: Response,
    method: string,
    path: string,
    who: string,
): Promise<WholeAnswer> {
    const whole = await wholeAnswerOf(response.clone(), new Map());
    assertStrictEquals(response.status, 403, who);
    assertEquals(
        await response.json(), { error: refusal(method, path) }, who,
    );
    return whole;
}

Deno.test('every caller but the person is answered one 403 on the'
+ ' person\'s door', async () => {
    const fx = await world();
    for (const organization of [STARK, WAYNE]) {
        await landMembership(
            fx.db, organization, PERSON, 'accepted', 'member', AT,
        );
    }
    await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    const path = own(STARK);
    const before = await ownerPairsOf(fx.db);
    for (const verb of VERBS) {
        const answers: WholeAnswer[] = [];
        for (const [who, token] of await strangers()) {
            answers.push(await assertRefused(
                await sendVerb(fx.db, verb, path, token),
                verb, path, verb + ' as ' + who,
            ));
        }
        for (const answer of answers) {
            assertEquals(answer, answers[0], verb);
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
});

Deno.test('a path identity never created is answered the 403 the'
+ ' seated person\'s door is', async () => {
    const fx = await world();
    await landMembership(
        fx.db, STARK, PERSON, 'accepted', 'member', AT,
    );
    await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    const absent = generateIdentifier();
    const seatedPath = own(STARK);
    const absentPath = doorOf(absent, STARK);
    const before = await ownerPairsOf(fx.db);
    for (const verb of VERBS) {
        for (const [who, token] of await strangers()) {
            const what = verb + ' as ' + who;
            const seatedAnswer = await assertRefused(
                await sendVerb(fx.db, verb, seatedPath, token),
                verb, seatedPath, what,
            );
            const mark = fx.calls().length;
            const response = await sendVerb(
                fx.db, verb, absentPath, token,
            );
            const absentAnswer = await wholeAnswerOf(
                response.clone(), new Map([[absent, PERSON]]),
            );
            await assertRefused(
                response, verb, absentPath, what + ', absent',
            );
            assertEquals(absentAnswer, seatedAnswer, what);
            assert(
                !JSON.stringify(fx.calls().slice(mark))
                    .includes(absent),
                what + ' read something of the absent identity',
            );
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
});

Deno.test('the person\'s door answers that 403 before the'
+ ' precondition and the body', async () => {
    const fx = await world();
    await landMembership(
        fx.db, STARK, PERSON, 'accepted', 'member', AT,
    );
    await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    const path = own(STARK);
    const before = await ownerPairsOf(fx.db);
    const callers: readonly [string, string][] = [
        ['Tony', await organizationToken(TONY, STARK)],
        ['Sarah', await organizationToken(SARAH, STARK)],
    ];
    for (const [who, token] of callers) {
        const puts: readonly [string, Response][] = [
            ['no precondition',
                await send(fx.db, 'PUT', path, token, MEMBER_BODY)],
            ['If-Match: nonsense', await send(
                fx.db, 'PUT', path, token, MEMBER_BODY,
                { 'If-Match': 'nonsense' },
            )],
            ['an empty name', await send(
                fx.db, 'PUT', path, token, { name: '' }, CREATE,
            )],
        ];
        for (const [what, response] of puts) {
            await assertRefused(response, 'PUT', path, who + ', ' + what);
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
});

Deno.test('a stranger\'s request on the person\'s door reads nothing'
+ ' of the person\'s', async () => {
    const documents = ['live', 'removed', 'never written'] as const;
    const answers: [string, WholeAnswer][] = [];
    for (const seatedAtStark of [true, false]) {
        for (const document of documents) {
            const fx = await world();
            await landMembership(
                fx.db, WAYNE, PERSON, 'accepted', 'member', AT,
            );
            if (seatedAtStark) {
                await landMembership(
                    fx.db, STARK, PERSON, 'accepted', 'member', AT,
                );
            }
            const live = document === 'never written'
                ? undefined
                : await landMemberPii(fx.db, WAYNE, PERSON, MEMBER_BODY);
            if (document === 'removed') {
                await landMemberPiiRemoval(fx.db, WAYNE, PERSON);
            }
            const path = own(WAYNE);
            const ifMatch = {
                'If-Match': live === undefined
                    ? '"' + generateIdentifier() + '"'
                    : tagOf(live),
            };
            const requests: readonly [
                typeof VERBS[number], Record<string, string>,
            ][] = [
                ['GET', {}],
                ['PUT', CREATE],
                ['PUT', ifMatch],
                ['DELETE', {}],
                ['DELETE', ifMatch],
            ];
            const before = await ownerPairsOf(fx.db);
            for (const [who, token] of await strangers()) {
                for (const [verb, headers] of requests) {
                    const what = verb + ' as ' + who + ', ' + document
                        + ', ' + JSON.stringify(headers)
                        + ', seated at Stark: ' + String(seatedAtStark);
                    const mark = fx.calls().length;
                    answers.push([verb, await assertRefused(
                        await send(
                            fx.db, verb, path, token,
                            verb === 'PUT' ? MEMBER_BODY : undefined,
                            headers,
                        ),
                        verb, path, what,
                    )]);
                    assert(
                        !JSON.stringify(fx.calls().slice(mark))
                            .includes(PERSON),
                        what + ' read something of the person',
                    );
                }
            }
            assertEquals(await ownerPairsOf(fx.db), before, document);
        }
    }
    for (const [verb, answer] of answers) {
        const first = answers.find(([other]) => other === verb);
        assert(first !== undefined, verb);
        assertEquals(answer, first[1], verb);
    }
});
