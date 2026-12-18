import { assertStrictEquals } from '@std/assert';
import { organizationSaveFailedWords } from
    '../web-app/app/organization-view.ts';
import {
    HTTP_TOO_MANY_REQUESTS,
    RequestError,
} from '../shared/http-errors.ts';
import { WRITE_BUDGET_SPENT } from '../api/write-budget.ts';
import { ORGANIZATION_NAME_REFUSED } from '../shared/text-rules.ts';
import { responseMessage } from './fixtures/response-message.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';

// What the organization door answers for a refused name, and
// the sentence an organization admin reads for it.
const NAME_SENTENCE = 'An organization name is 1 to 100 characters'
    + ' on one line, with no formatting characters.';
const FAILED = 'Failed to save organization';

function answered(
    status: number, answer: HttpMessage<unknown>,
): RequestError {
    return new RequestError(' (/x)', status, answer);
}

const WORDS: readonly (readonly [string, unknown, string])[] = [
    ['a refused name', answered(400, responseMessage(
        { error: ORGANIZATION_NAME_REFUSED },
    )), NAME_SENTENCE],
    ['a 400 with no reason',
        answered(400, responseMessage({})), FAILED],
    ['a 400 with an html page', answered(
        400, responseMessage('<html>Bad Request</html>')
            .withFieldPut('content-type', 'text/html'),
    ), FAILED],
    ['a 400 with a null body',
        answered(400, responseMessage(null)), FAILED],
    ['a 400 with an empty reason',
        answered(400, responseMessage({ error: '' })), FAILED],
    ['a spent day\'s budget', answered(
        HTTP_TOO_MANY_REQUESTS,
        responseMessage({ error: WRITE_BUDGET_SPENT }),
    ), 'Too much was written today, try again tomorrow.'],
    ['a 429 with no reason', answered(
        HTTP_TOO_MANY_REQUESTS, responseMessage({}),
    ), FAILED],
    ...[409, 412, 500].map((status) => [
        'a ' + status,
        answered(status, responseMessage({ error: 'refused' })),
        FAILED,
    ] as const),
    ['no answer', new TypeError('Failed to fetch'), FAILED],
];

for (const [name, err, words] of WORDS) {
    Deno.test(`an organization save that met ${name} says so`, () => {
        assertStrictEquals(organizationSaveFailedWords(err), words);
    });
}
