import {
    RequestError,
    HTTP_CONFLICT,
} from '../../shared/http-errors.ts';

export function refusalMessage(
    err: unknown,
    releasing: boolean,
): string {
    if (err instanceof RequestError && err.status === HTTP_CONFLICT) {
        return 'Someone else holds that work order';
    }
    return releasing
        ? 'Failed to release work order'
        : 'Failed to claim work order';
}
