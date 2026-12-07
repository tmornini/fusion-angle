import { assert, assertStrictEquals } from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import {
    attemptFor,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { nowUtc } from '../shared/types.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';

const SHA256_HEX = /^[0-9a-f]{64}$/;

Deno.test(
    'the owner reader returns a landed pair whole',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        const name = generateIdentifier();
        const pair = await formWriteMessagePair({
            method: 'PUT',
            pathname: '/organizations/'
                + 'AjdvjuECVZEgZoFajaIEkg/ideas/' + name,
            routePattern: 'organizations/:id/ideas/:id',
            routeSegments: [
                'organizations', ':id', 'ideas', ':id',
            ],
            pathSegments: [
                'organizations',
                'AjdvjuECVZEgZoFajaIEkg',
                'ideas',
                name,
            ],
            headerFields: [
                { name: 'authorization', value: 'Bearer t0k3n' },
            ],
            body: undefined,
            requesterIdentityId: 'XXZruirZyAOoRpNxaDnpSA',
            requestAt: nowUtc(),
            organization: 'AjdvjuECVZEgZoFajaIEkg',
            event: EVENT_FOR_NOBODY,
            responseBody: undefined,
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
        });
        const answer = await runWrite(
            db, attemptFor([pair]), [pair],
        );
        await answer.response.text();
        const owned = (await ownerPairsOf(db)).filter(
            (row) => row.id === pair.id,
        );
        assertStrictEquals(owned.length, 1);
        const row = owned[0]!;
        assert(row.request_secrets.startsWith('authorization: '));
        assert(SHA256_HEX.test(row.pair_hash));
    },
);
