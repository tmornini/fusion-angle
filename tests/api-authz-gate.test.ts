import { assertMatch, assertStrictEquals } from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { GET } from './in-page-facade.ts';
import { devToken } from './token-fixtures.ts';
import { seedRootAdmin } from './root-admin-fixture.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    framedRequest,
    invitationLatched,
} from './http-fixtures.ts';
import { operationIdHeader } from './operation-id-header.ts';

const BASE = 'http://localhost';

async function freshDb() {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

Deno.test('deny-by-default: a roleless principal is forbidden',
async () => {
    const db = await freshDb();   // no role granted
    const res = await handleRequest(db, framedRequest(
        `${BASE}/identities/`, {
            headers: {
                'Authorization': 'Bearer ' + await devToken(),
            },
        }));
    assertStrictEquals(res.status, 403);
    const body = await res.json() as { error: string };
    assertMatch(body.error, /forbidden/);
});

Deno.test('an admin is permitted', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        await devToken(), operationIdHeader(),
    )).query('status').toNumber(), 204);   // 204, not 403
});

Deno.test('role-grants routes are retired (404)', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const res = await handleRequest(db, framedRequest(
        `${BASE}/role-grants/rOEPOcVMQdJiiiMuiiEhlg`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + await devToken(),
            },
            body: JSON.stringify({
                organization_id: 'AjdvjuECVZEgZoFajaIEkg',
                identity_id: 'prBESZPjJDiuXCeZLmbiVw',
                role: 'viewer',
                action: 'granted',
                by_member_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: '2026-06-03T00:00:00.000000Z',
            }),
        }));
    assertStrictEquals(res.status, 404);
});

Deno.test('an organization admin may revoke an invitation', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const organization = 'AjdvjuECVZEgZoFajaIEkg';
    const token = 'Bearer ' + await devToken();
    const posted = await mailHandler(alwaysSent).handle(
        db, framedRequest(
            `${BASE}/organizations/${organization}/invitations/`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': token,
                    'operation-id': generateIdentifier(),
                },
                body: JSON.stringify({
                    email: 'invitee@example.test',
                    at: '2026-06-03T00:00:00.000000Z',
                    expiresAt: '2099-12-31T00:00:00.000000Z',
                }),
            }));
    assertStrictEquals(posted.status, 201);
    const { id } = await posted.json() as { id: string };
    const res = await handleRequest(db, await invitationLatched(
        db, framedRequest(
            `${BASE}/organizations/${organization}/invitations/`
                + id, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': token,
                    'operation-id': generateIdentifier(),
                },
                body: JSON.stringify({
                    state: 'revoked',
                    at: '2026-06-03T00:00:01.000000Z',
                }),
            })));
    assertStrictEquals(res.status, 200);
});

Deno.test('authentication precedes authorization (401 first)',
async () => {
    const db = await freshDb();
    const res = await handleRequest(
        db, framedRequest(`${BASE}/members`));
    assertStrictEquals(res.status, 401);   // no token, not 403
});
