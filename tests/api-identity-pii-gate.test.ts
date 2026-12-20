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
import { landMembership } from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';

// A person's identity PII answers its own person alone:
// every other caller the role policy passes, an organization
// admin of the person's own organization among them, is one
// 403, the same whoever sends it and whatever the person
// holds, before anything of the person is read.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const THIRD = generateIdentifier();
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
// A person seated at Stark and at Wayne.
const SHARED = generateIdentifier();
// A plain member of Wayne alone.
const WAYNE_MEMBER = generateIdentifier();
// A plain member of a third organization alone.
const THIRD_MEMBER = generateIdentifier();
// Seated nowhere.
const OUTSIDER = generateIdentifier();
// A service seated at Stark.
const SERVICE = generateIdentifier();
const AT = '2026-04-01T00:00:00.000000Z';

const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};
const SHARED_EMAIL = 'grace@example.com';
const CREATE = { 'If-None-Match': '*' };
// The strangers the role policy passes on POST and QUERY.
const ORGANIZATION_ADMINS: ReadonlySet<string> = new Set([
    'Tony at Stark', 'Tony at Wayne',
]);
const SEATLESS = 'a caller seated nowhere';
const NO_ORGANIZATION = 'forbidden: identity has no organization';

// A PUT may keep only the slot's address, and an empty slot
// admits only ''.
const IDENTITY_BODY = (email: string) => ({
    name: 'Ada Byron', email, phone: '', bio: '',
});

function piiPathOf(id: Id): string {
    return '/identities/' + id + '/pii';
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

function roleRefusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' requires a role this principal lacks';
}

type World = {
    readonly db: BackedDbAdapter;
    readonly calls: () => readonly LoggedCall[];
};

// Stark, Wayne, and a third organization; Tony an
// organization admin at Stark and at Wayne; Sarah a plain
// member at Stark, her identity PII never written; a
// service at Stark; a plain member at Wayne and one at the
// third; PERSON seated at Stark alone and SHARED at Stark
// and at Wayne, each with live identity PII; every call the
// backend takes, logged.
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
    await landMembership(db, STARK, PERSON, 'accepted', 'member', AT);
    await seedPersonIdentity(db, SHARED, {
        name: 'Grace Hopper', email: SHARED_EMAIL,
        phone: '', bio: '',
    });
    await landMembership(db, STARK, SHARED, 'accepted', 'member', AT);
    await landMembership(db, WAYNE, SHARED, 'accepted', 'member', AT);
    return { db, calls: () => log.calls() };
}

// Every caller who is not the target, each by what it is.
async function strangers(): Promise<readonly [string, string][]> {
    return [
        ['Sarah', await organizationToken(SARAH, STARK)],
        ['a plain member of Wayne',
            await organizationToken(WAYNE_MEMBER, WAYNE)],
        ['Tony at Stark', await organizationToken(TONY, STARK)],
        ['Tony at Wayne', await organizationToken(TONY, WAYNE)],
        ['a member of a third organization',
            await organizationToken(THIRD_MEMBER, THIRD)],
        [SEATLESS, await reachableToken(OUTSIDER, [])],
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

// The answer whole, each key of `named` replaced by its
// value, once its status and its error are the ones named.
async function answered(
    response: Response,
    status: number,
    error: string,
    who: string,
    named: ReadonlyMap<string, string> = new Map(),
): Promise<WholeAnswer> {
    const whole = await wholeAnswerOf(response.clone(), named);
    assertStrictEquals(response.status, status, who);
    assertEquals(await response.json(), { error }, who);
    return whole;
}

// The bells rung since a mark: each ledger statement the
// backend took.
function bellsSince(fx: World, mark: number): number {
    return fx.calls().slice(mark)
        .filter((call) => call.method === 'executeLedger').length;
}

// The person's own read of their identity PII's head tag.
async function headTagOf(
    db: DbAdapter,
    id: Id,
    token: string,
): Promise<string> {
    const response = await send(db, 'GET', piiPathOf(id), token);
    assertStrictEquals(response.status, 200, 'own GET of ' + id);
    await response.body?.cancel();
    const tag = response.headers.get('ETag');
    assert(tag !== null, 'own GET of ' + id + ' names its head');
    return tag;
}

// The person's own PUT, under their head, lands one pair and
// rings once: the world under test can land.
async function assertOwnPutLands(
    fx: World,
    id: Id,
    email: string,
): Promise<void> {
    const token = await organizationToken(id, STARK);
    const tag = await headTagOf(fx.db, id, token);
    const before = (await ownerPairsOf(fx.db)).length;
    const mark = fx.calls().length;
    const response = await send(
        fx.db, 'PUT', piiPathOf(id), token, IDENTITY_BODY(email),
        { 'If-Match': tag },
    );
    assertStrictEquals(response.status, 200, 'own PUT of ' + id);
    await response.body?.cancel();
    assertStrictEquals(
        (await ownerPairsOf(fx.db)).length, before + 1,
    );
    assertStrictEquals(bellsSince(fx, mark), 1);
}

Deno.test('every caller but the person is answered one 403, and'
+ ' nothing lands or rings', async () => {
    const fx = await world();
    const targets: readonly [Id, string][] = [
        [PERSON, MEMBER_BODY.email],
        [SHARED, SHARED_EMAIL],
    ];
    const tags = new Map<Id, string>();
    for (const [target] of targets) {
        tags.set(target, await headTagOf(
            fx.db, target, await organizationToken(target, STARK),
        ));
    }
    const callers = await strangers();
    const before = await ownerPairsOf(fx.db);
    const mark = fx.calls().length;
    const wholes = new Map<string, WholeAnswer>();
    for (const [target, email] of targets) {
        const path = piiPathOf(target);
        const named = new Map(
            target === SHARED ? [[SHARED, PERSON]] : [],
        );
        const requests: readonly [
            string, unknown, Record<string, string>,
        ][] = [
            ['GET', undefined, {}],
            ['PUT', IDENTITY_BODY(email), CREATE],
            ['PUT', IDENTITY_BODY(email),
                { 'If-Match': tags.get(target)! }],
            ['DELETE', undefined, {}],
            ['POST', {}, {}],
            ['QUERY', { q: 'x' }, {}],
        ];
        for (const [who, token] of callers) {
            for (const [method, body, headers] of requests) {
                if (who === SEATLESS && method !== 'GET') continue;
                const byRole = (method === 'POST' || method === 'QUERY')
                    && !ORGANIZATION_ADMINS.has(who);
                const what = method + ' ' + JSON.stringify(headers)
                    + ' as ' + who + ' of ' + target;
                const whole = await answered(
                    await send(fx.db, method, path, token, body, headers),
                    403,
                    byRole
                        ? roleRefusal(method, path)
                        : refusal(method, path),
                    what,
                    named,
                );
                const key = method + ' ' + JSON.stringify(
                    Object.keys(headers),
                ) + (byRole ? ' role' : ' refusal');
                const first = wholes.get(key);
                if (first === undefined) {
                    wholes.set(key, whole);
                } else {
                    assertEquals(whole, first, what);
                }
            }
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(bellsSince(fx, mark), 0);
    await assertOwnPutLands(fx, PERSON, MEMBER_BODY.email);
});

Deno.test('a live, a removed, and a never-written identity PII are'
+ ' answered the same 403, and nothing of them is read', async () => {
    const fx = await world();
    const removed = await send(
        fx.db, 'DELETE', piiPathOf(SHARED),
        await organizationToken(SHARED, STARK),
    );
    assertStrictEquals(removed.status, 204);
    const never = generateIdentifier();
    await seedSeat(fx.db, STARK, never, 'member');
    const absent = generateIdentifier();
    const standIn = generateIdentifier();
    const callers: readonly [string, string][] = [
        ['Tony at Stark', await organizationToken(TONY, STARK)],
        ['a plain member of Wayne',
            await organizationToken(WAYNE_MEMBER, WAYNE)],
        [SEATLESS, await reachableToken(OUTSIDER, [])],
    ];
    const before = await ownerPairsOf(fx.db);
    for (const [who, token] of callers) {
        const answers: WholeAnswer[] = [];
        for (const target of [PERSON, SHARED, never, absent]) {
            const path = piiPathOf(target);
            const what = 'GET as ' + who + ' of ' + target;
            const mark = fx.calls().length;
            answers.push(await answered(
                await send(fx.db, 'GET', path, token),
                403, refusal('GET', path), what,
                new Map([[target, standIn]]),
            ));
            assert(
                !JSON.stringify(fx.calls().slice(mark))
                    .includes(target),
                what + ' read something of the target',
            );
        }
        for (const answer of answers) {
            assertEquals(answer, answers[0], who);
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
});

Deno.test('the refusal comes before the body and the precondition',
async () => {
    const fx = await world();
    const token = await organizationToken(TONY, STARK);
    const path = piiPathOf(PERSON);
    const stale = { 'If-Match': '"' + generateIdentifier() + '"' };
    const before = await ownerPairsOf(fx.db);
    const mark = fx.calls().length;
    const requests: readonly [
        string, string, unknown, Record<string, string>,
    ][] = [
        ['a malformed body', 'PUT', { name: 5 }, CREATE],
        ['a stale If-Match', 'PUT',
            IDENTITY_BODY(MEMBER_BODY.email), stale],
        ['no precondition', 'PUT',
            IDENTITY_BODY(MEMBER_BODY.email), {}],
        ['a stale If-Match', 'DELETE', undefined, stale],
    ];
    for (const [what, method, body, headers] of requests) {
        await answered(
            await send(fx.db, method, path, token, body, headers),
            403, refusal(method, path), method + ', ' + what,
        );
    }
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(bellsSince(fx, mark), 0);
    await assertOwnPutLands(fx, PERSON, MEMBER_BODY.email);
});

Deno.test('the person is served in every state', async () => {
    const fx = await world();
    const token = await organizationToken(SARAH, STARK);
    const path = piiPathOf(SARAH);
    const statusOf = async (
        method: string,
        body?: unknown,
        headers?: Record<string, string>,
    ): Promise<[number, string | null]> => {
        const response = await send(
            fx.db, method, path, token, body, headers,
        );
        await response.body?.cancel();
        return [response.status, response.headers.get('ETag')];
    };
    assertStrictEquals((await statusOf('GET'))[0], 404);
    assertStrictEquals(
        (await statusOf('PUT', IDENTITY_BODY(''), CREATE))[0], 201,
    );
    const [read, tag] = await statusOf('GET');
    assertStrictEquals(read, 200);
    assert(tag !== null);
    assertStrictEquals(
        (await statusOf('PUT', IDENTITY_BODY(''), { 'If-Match': tag }))
            [0],
        200,
    );
    assertStrictEquals((await statusOf('DELETE'))[0], 204);
    assertStrictEquals((await statusOf('GET'))[0], 410);
    assertStrictEquals((await statusOf('DELETE'))[0], 204);

    await seedPersonIdentity(
        fx.db, OUTSIDER, IDENTITY_BODY('outsider@example.com'),
    );
    const outsiderPath = piiPathOf(OUTSIDER);
    const seatless = await reachableToken(OUTSIDER, []);
    const live = await send(fx.db, 'GET', outsiderPath, seatless);
    assertStrictEquals(live.status, 200);
    assertEquals(
        await live.json(),
        { id: OUTSIDER, ...IDENTITY_BODY('outsider@example.com') },
    );
    const erased = await send(
        fx.db, 'DELETE', outsiderPath,
        await organizationToken(OUTSIDER, STARK),
    );
    assertStrictEquals(erased.status, 204);
    const gone = await send(fx.db, 'GET', outsiderPath, seatless);
    assertStrictEquals(gone.status, 410);
    await gone.body?.cancel();
});

Deno.test('a person\'s own POST and QUERY are the role policy\'s 403,'
+ ' an organization admin\'s own the 405', async () => {
    const fx = await world();
    const callers: readonly [string, Id, string, (
        method: string, path: string,
    ) => [number, string]][] = [
        ['Sarah', SARAH, await organizationToken(SARAH, STARK),
            (method, path) => [403, roleRefusal(method, path)]],
        ['Tony', TONY, await organizationToken(TONY, STARK),
            (method, path) => [
                405, 'Method ' + method + ' not allowed on ' + path,
            ]],
        [SEATLESS, OUTSIDER, await reachableToken(OUTSIDER, []),
            () => [403, NO_ORGANIZATION]],
    ];
    const before = await ownerPairsOf(fx.db);
    const mark = fx.calls().length;
    for (const [who, id, token, expected] of callers) {
        const path = piiPathOf(id);
        for (const [method, body] of [
            ['POST', {}], ['QUERY', { q: 'x' }],
        ] as const) {
            const [status, error] = expected(method, path);
            await answered(
                await send(fx.db, method, path, token, body),
                status, error, method + ' as ' + who,
            );
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(bellsSince(fx, mark), 0);
    await assertOwnPutLands(fx, PERSON, MEMBER_BODY.email);
});

// No role holds HEAD or OPTIONS, and the `admin` role alone
// holds PATCH. The answer handleRequest gives a HEAD carries
// its refusal's body, as every other verb's does.
Deno.test('HEAD and OPTIONS are the role policy\'s 403 to every seated'
+ ' caller, and PATCH is answered as POST is', async () => {
    const fx = await world();
    const role = (method: string, path: string): [number, string] =>
        [403, roleRefusal(method, path)];
    const callers: readonly [string, Id, string, (
        method: string, path: string,
    ) => [number, string]][] = [
        ['Sarah of her own', SARAH, await organizationToken(SARAH, STARK),
            role],
        ['Tony of his own', TONY, await organizationToken(TONY, STARK),
            (method, path) => method === 'PATCH'
                ? [405, 'Method PATCH not allowed on ' + path]
                : role(method, path)],
        ['Tony of PERSON\'s', PERSON, await organizationToken(TONY, STARK),
            (method, path) => method === 'PATCH'
                ? [403, refusal(method, path)]
                : role(method, path)],
        [SEATLESS + ' of its own', OUTSIDER,
            await reachableToken(OUTSIDER, []),
            () => [403, NO_ORGANIZATION]],
    ];
    const before = await ownerPairsOf(fx.db);
    const mark = fx.calls().length;
    for (const [who, id, token, expected] of callers) {
        const path = piiPathOf(id);
        for (const [method, body] of [
            ['HEAD', undefined], ['OPTIONS', undefined], ['PATCH', {}],
        ] as const) {
            const [status, error] = expected(method, path);
            await answered(
                await send(fx.db, method, path, token, body),
                status, error, method + ' as ' + who,
            );
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(bellsSince(fx, mark), 0);
    await assertOwnPutLands(fx, PERSON, MEMBER_BODY.email);
});

Deno.test('a seatless caller\'s writes are the organization fence\'s,'
+ ' for its own id and another\'s alike', async () => {
    const fx = await world();
    await seedPersonIdentity(
        fx.db, OUTSIDER, IDENTITY_BODY('outsider@example.com'),
    );
    const token = await reachableToken(OUTSIDER, []);
    const tag = await headTagOf(fx.db, OUTSIDER, token);
    const before = await ownerPairsOf(fx.db);
    const mark = fx.calls().length;
    const requests: readonly [
        string, unknown, Record<string, string>, readonly Id[],
    ][] = [
        ['PUT', IDENTITY_BODY('outsider@example.com'),
            { 'If-Match': tag }, [OUTSIDER, PERSON]],
        ['DELETE', undefined, {}, [OUTSIDER, PERSON]],
        ['POST', {}, {}, [PERSON]],
        ['QUERY', { q: 'x' }, {}, [PERSON]],
    ];
    for (const [method, body, headers, targets] of requests) {
        const answers: WholeAnswer[] = [];
        for (const target of targets) {
            answers.push(await answered(
                await send(
                    fx.db, method, piiPathOf(target), token, body,
                    headers,
                ),
                403, NO_ORGANIZATION, method + ' of ' + target,
            ));
        }
        for (const answer of answers) {
            assertEquals(answer, answers[0], method);
        }
    }
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(bellsSince(fx, mark), 0);
    await assertOwnPutLands(fx, PERSON, MEMBER_BODY.email);
});
