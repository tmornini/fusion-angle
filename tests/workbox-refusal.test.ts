import { assertEquals } from '@std/assert';
import {
    NOT_ASSIGNED_TOAST,
    creationRefusalMessage,
    refusalMessage,
} from '../web-app/app/workbox-refusal.ts';
import {
    RequestError,
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
    HTTP_NOT_FOUND,
} from '../shared/http-errors.ts';
import { responseMessage } from './fixtures/response-message.ts';

function refusal(message: string, status: number): RequestError {
    return new RequestError(
        message,
        status,
        responseMessage({ error: message }, {}, status),
    );
}

Deno.test(
    'a claim refused 403 toasts that it is not assigned to you',
    () => {
        const err = refusal(
            'work order is not assigned to you',
            HTTP_FORBIDDEN,
        );
        assertEquals(
            refusalMessage(err, false),
            'This work order is not assigned to you',
        );
        assertEquals(refusalMessage(err, false), NOT_ASSIGNED_TOAST);
    },
);

Deno.test(
    'a release refused 403 keeps its own words',
    () => {
        assertEquals(
            refusalMessage(
                refusal('forbidden', HTTP_FORBIDDEN), true,
            ),
            'Failed to release work order',
        );
    },
);

Deno.test(
    'a 409 still toasts that someone else holds it',
    () => {
        const err = refusal('held', HTTP_CONFLICT);
        assertEquals(
            refusalMessage(err, false),
            'Someone else holds that work order',
        );
        assertEquals(
            refusalMessage(refusal('gone', HTTP_NOT_FOUND), false),
            'Failed to claim work order',
        );
        assertEquals(
            refusalMessage(refusal('gone', HTTP_NOT_FOUND), true),
            'Failed to release work order',
        );
        assertEquals(
            refusalMessage(new Error('x'), false),
            'Failed to claim work order',
        );
        assertEquals(
            refusalMessage(new Error('x'), true),
            'Failed to release work order',
        );
    },
);

Deno.test(
    'a create refused 403 toasts that it is not assigned to you; '
    + 'any other failure toasts the old words',
    () => {
        assertEquals(
            creationRefusalMessage(
                refusal('not assigned', HTTP_FORBIDDEN),
            ),
            'This work order is not assigned to you',
        );
        assertEquals(
            creationRefusalMessage(refusal('held', HTTP_CONFLICT)),
            'Failed to create work order',
        );
        assertEquals(
            creationRefusalMessage(new Error('x')),
            'Failed to create work order',
        );
    },
);
