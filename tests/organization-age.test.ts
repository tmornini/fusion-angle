import { assertStrictEquals } from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import type { DbAdapter } from '../api/db.ts';
import {
    isYoungOrganization,
    YOUNG_ORGANIZATION_DAYS,
} from '../api/derive-organizations.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    MS_PER_DAY,
    MS_PER_SECOND,
    SECONDS_PER_HOUR,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { putOrganizationDocument } from './root-admin-fixture.ts';

// An organization's age. A sign-up made it when its
// document's first row was asked for by a person, and it is
// young for YOUNG_ORGANIZATION_DAYS from that row's stamp;
// the seed's are asked for by the system identity and are
// never young. Each row here is placed by hand, its
// requester and its stamp chosen.

const BORN_AT = '2026-03-01T00:00:00.000000Z';
const BORN_MS = Date.parse(BORN_AT);
const MS_PER_HOUR = SECONDS_PER_HOUR * MS_PER_SECOND;
const YOUNG_MS = YOUNG_ORGANIZATION_DAYS * MS_PER_DAY;

async function freshDb(): Promise<DbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

function stampOf(ms: number): string {
    return addUtcSeconds(BORN_AT, (ms - BORN_MS) / MS_PER_SECOND);
}

Deno.test('an organization a sign-up made is young for thirty'
    + ' days', async () => {
    const db = await freshDb();
    const id = generateIdentifier();
    await putOrganizationDocument(
        db, id, 'Signed up', generateIdentifier(), BORN_AT,
    );
    const almost = BORN_MS + YOUNG_MS - MS_PER_HOUR;
    assertStrictEquals(
        await isYoungOrganization(db.messagePairs, id, almost),
        true,
    );
    assertStrictEquals(
        await isYoungOrganization(
            db.messagePairs, id, BORN_MS + YOUNG_MS,
        ),
        false,
    );
});

Deno.test('one the seed made is never young', async () => {
    const db = await freshDb();
    const id = generateIdentifier();
    await putOrganizationDocument(
        db, id, 'Seeded', SYSTEM_MEMBER_ID, BORN_AT,
    );
    assertStrictEquals(
        await isYoungOrganization(db.messagePairs, id, BORN_MS),
        false,
    );
});

Deno.test('a rename does not change an organization\'s age or'
    + ' maker', async () => {
    const db = await freshDb();
    // Signed up, then renamed by a person a day before it
    // comes of age: its age is its first row's.
    const signedUp = generateIdentifier();
    const person = generateIdentifier();
    await putOrganizationDocument(
        db, signedUp, 'Before', person, BORN_AT,
    );
    await putOrganizationDocument(
        db, signedUp, 'After', person,
        stampOf(BORN_MS + YOUNG_MS - MS_PER_DAY),
    );
    assertStrictEquals(
        await isYoungOrganization(
            db.messagePairs, signedUp, BORN_MS + YOUNG_MS,
        ),
        false,
    );
    // Seeded, then renamed by a person: its maker is its
    // first row's.
    const seeded = generateIdentifier();
    await putOrganizationDocument(
        db, seeded, 'Before', SYSTEM_MEMBER_ID, BORN_AT,
    );
    const renamedAt = BORN_MS + MS_PER_DAY;
    await putOrganizationDocument(
        db, seeded, 'After', person, stampOf(renamedAt),
    );
    assertStrictEquals(
        await isYoungOrganization(
            db.messagePairs, seeded, renamedAt + MS_PER_HOUR,
        ),
        false,
    );
});

Deno.test('one with no document yet is young', async () => {
    const db = await freshDb();
    assertStrictEquals(
        await isYoungOrganization(
            db.messagePairs, generateIdentifier(), BORN_MS,
        ),
        true,
    );
});
