import type { Id } from '../shared/types.ts';
import {
    identityTargetsFor,
    type NotificationEvent,
} from '../shared/notifications.ts';
import { ANONYMOUS_ID } from './access-token.ts';

// Who a write rings, named where its pair is formed: every
// row the operation lands carries this one event.

// A route's write rings its fenced organization, the
// identity its route names, and its actor, so the writer's
// other tabs hear it even under a flat token that matches no
// organization. No body names anyone.
export function writeEventFor(
    routePattern: string,
    params: readonly string[],
    organization: Id | undefined,
    actor: Id,
): NotificationEvent {
    const identityIds = new Set(
        identityTargetsFor(routePattern, params),
    );
    if (actor !== ANONYMOUS_ID) {
        identityIds.add(actor);
    }
    return {
        kind: 'scoped',
        organizationIds: organization === undefined
            ? []
            : [organization],
        identityIds: [...identityIds],
    };
}

// An invitation or a membership rings its organization, its
// identity, and its actor.
export function membershipEventFor(
    organizationId: Id,
    identityId: Id,
    actor: Id,
): NotificationEvent {
    return {
        kind: 'scoped',
        organizationIds: [organizationId],
        identityIds: [...new Set([identityId, actor])],
    };
}
