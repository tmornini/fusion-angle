import {
    RequestError,
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
} from '../../shared/http-errors.ts';

export const NOT_ASSIGNED_TOAST =
    'This work order is not assigned to you';

export function refusalMessage(
    err: unknown,
    releasing: boolean,
): string {
    // Only a claim is refused for assignment: a release's
    // 403 is some other refusal and keeps its own words.
    if (
        !releasing
        && err instanceof RequestError
        && err.status === HTTP_FORBIDDEN
    ) {
        return NOT_ASSIGNED_TOAST;
    }
    if (err instanceof RequestError && err.status === HTTP_CONFLICT) {
        return 'Someone else holds that work order';
    }
    return releasing
        ? 'Failed to release work order'
        : 'Failed to claim work order';
}

export function creationRefusalMessage(err: unknown): string {
    if (err instanceof RequestError && err.status === HTTP_FORBIDDEN) {
        return NOT_ASSIGNED_TOAST;
    }
    return 'Failed to create work order';
}
