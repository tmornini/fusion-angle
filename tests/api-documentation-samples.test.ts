import { assertEquals } from '@std/assert';
import { routes } from '../api/routes.ts';
import { readSample } from '../web-app/api-documentation/shapes.ts';
import {
    endpointsOf,
    NO_SAMPLE,
} from '../web-app/app/api-documentation-story.ts';

const SAMPLES_ROOT = 'web-app/api-documentation/samples/';

Deno.test('every endpoint sample names its route\'s path'
    + ' parameters', () => {
    for (const { row, hash } of endpointsOf(routes)) {
        if (NO_SAMPLE.has(hash)) continue;
        const read = readSample(JSON.parse(
            Deno.readTextFileSync(SAMPLES_ROOT + hash + '.json'),
        ));
        if (read.kind === 'fault') {
            throw new Error(hash + ': ' + read.reason);
        }
        assertEquals(
            read.sample.pathIds.map(({ name }) => name),
            row.segments.filter((segment) => segment.startsWith(':')),
            hash,
        );
    }
});

const PROFILE_GET = 'get/organizations/id/invitations/membership-id/profile';

Deno.test('the profile GET\'s sample is the story member reading'
    + ' her own profile', () => {
    const read = readSample(JSON.parse(
        Deno.readTextFileSync(SAMPLES_ROOT + PROFILE_GET + '.json'),
    ));
    if (read.kind === 'fault') {
        throw new Error(PROFILE_GET + ': ' + read.reason);
    }
    assertEquals(
        read.sample.exchanges.map(({ caller, response }) =>
            [caller, response.status]
        ),
        [['member', 200]],
    );
    assertEquals(
        read.sample.pathIds.find(
            ({ name }) => name === ':membership-id',
        )?.value,
        'AjdvjuECVZEgZoFajaIEkg:MQFcPtrZPIGjMCRAXtZUnA',
    );
});
