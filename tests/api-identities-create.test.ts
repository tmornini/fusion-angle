import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { GET } from './in-page-facade.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { DEV_TOKEN, devToken } from './token-fixtures.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import { seedOrganizationMember } from './root-admin-fixture.ts';
import {
    apiRequest,
    storedPutBodyText,
} from './http-fixtures.ts';
import { seedBarePerson } from './identity-fixtures.ts';
import {
    deriveIdentityPii,
    deriveCredentialsFor,
} from '../api/derive-identity-spine.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { operationIdHeader } from
    './operation-id-header.ts';


const MEMBER = generateIdentifier();

async function freshDb() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

// The PII facet — the contact fields the identity_pii store
// re-validates after the composing POST puts it.
function pii(name: string) {
    return {
        name,
        email: `${name}@example.com`.toLowerCase(),
        phone: '',
        bio: '',
    };
}

function req(
    method: string, path: string, token: string,
    body?: unknown,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
    });
}

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

async function assertForbidden(
    db: MemoryDbAdapter,
    method: string,
    path: string,
    errorOf: (method: string, path: string) => string,
    body?: unknown,
): Promise<void> {
    const res = await handleRequest(
        db, req(method, path, DEV_TOKEN, body),
    );
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), {
        error: errorOf(method, path),
    });
}

Deno.test(
    'POST identities/ is 405 and stores nothing',
    async () => {
        const db = await freshDb();
        const id = generateIdentifier();
        const before = (await db.messagePairs.getAll()).length;
        const res = await handleRequest(db, req(
            'POST', '/identities/', DEV_TOKEN,
            { id, kind: 'person' },
        ));
        assertStrictEquals(res.status, 405);
        assertEquals(await res.json(), {
            error: 'Method POST not allowed on /identities/',
        });
        assertStrictEquals(
            await db.messagePairs.getHeadPair('/identities/', id),
            null,
        );
        assertStrictEquals(
            (await db.messagePairs.getAll()).length, before,
        );
    },
);

Deno.test(
    'an organization admin cannot read, write, or give PII to'
    + ' a membership-less person',
    async () => {
        const db = await freshDb();
        const id = 'pnXmXrxOWayANgDLdCjuBw';
        await seedBarePerson(db, id);
        const stored = JSON.parse(
            await storedPutBodyText(db, '/identities/', id),
        ) as { kind: string };
        assertStrictEquals(stored.kind, 'person');
        await assertForbidden(
            db, 'GET', '/identities/' + id, outside,
        );
        await assertRejects(() => deriveIdentityPii(db, id));
        await assertForbidden(
            db, 'PUT', '/identities/' + id + '/pii', refusal,
            pii('Alice'),
        );
        await assertRejects(() => deriveIdentityPii(db, id));
        const creds = await deriveCredentialsFor(db, id);
        assertStrictEquals(creds.length, 0);
    },
);

Deno.test(
    'an organization admin PUT identities/:id/pii on a'
    + ' membership-less person is forbidden and leaves it'
    + ' PII-less',
    async () => {
        const db = await freshDb();
        const torn = generateIdentifier();
        await seedBarePerson(db, torn);
        await assertForbidden(
            db, 'PUT', '/identities/' + torn + '/pii', refusal, {
                name: 'Torn',
                email: 'torn@example.com',
                phone: '',
            },
        );
        const stored = JSON.parse(
            await storedPutBodyText(db, '/identities/', torn),
        ) as { kind: string };
        assertStrictEquals(stored.kind, 'person');
        await assertForbidden(
            db, 'GET', '/identities/' + torn, outside,
        );
        await assertRejects(
            () => deriveIdentityPii(db, torn));
    },
);

Deno.test(
    'a plain member\'s POST identities/ is 403',
    async () => {
        const memberDb = memoryDbAdapter();
        await memberDb.postSchemaCreation();
        await seedOrganizationMember(memberDb, MEMBER);
        const token = await devToken(MEMBER);
        const denied = await handleRequest(
            memberDb, req('POST', '/identities/', token, {
                id: 'prBESZPjJDiuXCeZLmbiVw',
                kind: 'person',
            }));
        assertStrictEquals(denied.status, 403);
        assertEquals(await denied.json(), {
            error: 'forbidden: POST /identities/ requires a'
                + ' role this principal lacks',
        });
        // The denied member wrote nothing on the message plane
        // — no identities/prBESZPjJDiuXCeZLmbiVw document.
        assertStrictEquals(
            await memberDb.messagePairs.getHeadPair(
                '/identities/', 'prBESZPjJDiuXCeZLmbiVw',
            ),
            null,
        );
        await assertRejects(
            () => GET(memberDb, 'identities/prBESZPjJDiuXCeZLmbiVw', token,
                operationIdHeader()),
        );
    },
);
