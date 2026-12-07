import { assert, assertStrictEquals } from '@std/assert';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { PostgresBackend } from
    '../api/backend-postgres.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { seedEmptyDatabase } from '../server/seed.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
// The test hasher, which a seeded PBKDF2 sign-in rehashes
// with.
import './hmac-test-key.ts';
import { testHashPassword } from './mock-seed.ts';
import { apiRequest, presentedFields } from './http-fixtures.ts';
import { openPoolToFullWidth } from './fixtures/open-pool.ts';
import { defineStoreAcceptance } from
    './store-acceptance.ts';
import {
    API_URL,
    createFencedSchema,
    createOwnerSchema,
    dropOwnerSchema,
    OWNER_URL,
} from './fixtures/postgres-logins.ts';

// Live Postgres runner for defineStoreAcceptance, and
// sign-in over the api login. ./validate stays
// Postgres-free: skip when FA_POSTGRES_OWNER_URL or
// FA_POSTGRES_API_URL is unset. One schema per file; open()
// wipes + ensures tables before seedAdminSchema. Do not
// share schemas across files.

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_acceptance';
    if (!IDENT.test(name)) {
        throw new Error('invalid FA_SCHEMA_NAME');
    }
    return name;
}

function urlWithSearchPath(
    url: string,
    schema: string,
): string {
    const parsed = new URL(url);
    parsed.searchParams.set('search_path', schema);
    return parsed.href;
}

const PKCE_VERIFIER = 'pkce-verifier-pg-acceptance';

if (OWNER_URL === undefined || OWNER_URL === ''
    || API_URL === undefined || API_URL === '') {
    Deno.test(
        'postgres acceptance skipped without the owner and api'
            + ' URLs',
        { ignore: true }, // a login's URL is unset
        () => {},
    );
} else {
    // A local const keeps its narrowing inside closures;
    // an import does not.
    const apiUrl = API_URL;
    const schema = schemaName();
    const sql = connectPostgres(
        urlWithSearchPath(OWNER_URL, schema),
    );
    const backend = new PostgresBackend(sql);

    Deno.test.beforeAll(async () => {
        await createFencedSchema(sql, schema);
        await openPoolToFullWidth(sql);
    });

    Deno.test.afterAll(async () => {
        try {
            await dropOwnerSchema(sql, schema);
        } finally {
            await sql.end();
        }
    });

    defineStoreAcceptance('postgres', async () => {
        // Fresh tables each case: drop and recreate this
        // file's private schema. backend.deleteSchema()
        // resets the public schema, not this one.
        await dropOwnerSchema(sql, schema);
        await createFencedSchema(sql, schema);
        await backend.ensureTable();
        return new BackedDbAdapter(
            backend,
            async () => {},
        );
    });

    async function signIn(
        db: BackedDbAdapter,
        username: string,
        password: string,
    ): Promise<Response> {
        const challenge = bytesToBase64Url(
            await sha256Bytes(PKCE_VERIFIER),
        );
        return handleRequest(db, apiRequest({
            method: 'POST',
            path: '/authentication/authorize',
            headers: {
                authorization: basicAuthorization(username, password),
            },
            body: {
                method: 'password',
                client_id: 'web',
                code_challenge: challenge,
                code_challenge_method: 'S256',
            },
        }));
    }

    // Spec decision 6 end to end: the owner's mock-data seed
    // fills and fences the schema; the api login reads the
    // verifier through fa_credential_secrets and lands the
    // code and the rehash.
    Deno.test('postgres: sign-in runs over the api login',
    async () => {
        await dropOwnerSchema(sql, schema);
        await createOwnerSchema(sql, schema);
        const seeded = await seedEmptyDatabase(
            new BackedDbAdapter(backend, async () => {}),
            'mock-data',
            { hashPassword: testHashPassword },
        );
        const person = seeded.identities[0];
        assert(person !== undefined, 'the seed minted no sign-in');
        const api = connectPostgres(
            urlWithSearchPath(apiUrl, schema),
        );
        try {
            const db = new BackedDbAdapter(
                new PostgresBackend(api),
                async () => {},
            );
            const issued = await signIn(
                db, person.username, person.password,
            );
            assertStrictEquals(issued.status, 200);
            const { code } = await presentedFields(issued);
            assert(
                typeof code === 'string' && code !== '',
                'the sign-in issued no code',
            );
            const refused = await signIn(
                db, person.username, person.password + 'x',
            );
            await refused.body?.cancel();
            assertStrictEquals(refused.status, 401);
        } finally {
            await api.end();
        }
    });
}
