import { assertStrictEquals } from '@std/assert';
import { removeFailedWords } from
    '../web-app/identities/identity-panel.ts';
import {
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
    RequestError,
} from '../shared/http-errors.ts';
import { responseMessage } from './fixtures/response-message.ts';

function refused(status: number): RequestError {
    return new RequestError(
        'refused', status,
        responseMessage({ error: 'refused' }, {}, status),
    );
}

Deno.test('a removal refused as hers alone says so', () => {
    assertStrictEquals(
        removeFailedWords(refused(HTTP_FORBIDDEN)),
        'You cannot remove this person\'s personal'
            + ' information; they can.',
    );
});

Deno.test('any other failed removal says it failed', () => {
    assertStrictEquals(
        removeFailedWords(refused(HTTP_CONFLICT)),
        'Failed to remove PII',
    );
    assertStrictEquals(
        removeFailedWords(new TypeError('offline')),
        'Failed to remove PII',
    );
});
