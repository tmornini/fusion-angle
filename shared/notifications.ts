// The bell's event: the organizations and identities a
// write names, or every stream. The server's bell carries
// it (LISTEN/NOTIFY under Postgres), and the hub matches it
// to each stream's identity and organization; a browser
// hears only "read again". This module owns only the event
// shape and target derivation — Decision 5.

export type NotificationEvent =
    | {
        readonly kind: 'scoped';
        readonly organizationIds: readonly string[];
        readonly identityIds: readonly string[];
    }
    | { readonly kind: 'full' };

// A write that rings nobody: a token mint, and the seed's
// formed pairs.
export const EVENT_FOR_NOBODY: NotificationEvent = {
    kind: 'scoped',
    organizationIds: [],
    identityIds: [],
};

// The identity a route's write names: the `:id` of an
// `identities/:id…` route, and no other. A body names
// nobody: a credential keeps its body's own `identity_id`,
// tied to no path, so a body could ring any identity.
export function identityTargetsFor(
    routePattern: string,
    params: readonly string[],
): readonly string[] {
    if (!routePattern.startsWith('identities/:id')) {
        return [];
    }
    const id = params[0];
    return id === undefined || id === '' ? [] : [id];
}

function isStringArray(
    value: unknown,
): value is readonly string[] {
    return Array.isArray(value)
        && value.every((v) => typeof v === 'string');
}

export function notificationEventFromWire(
    data: unknown,
): NotificationEvent {
    if (typeof data === 'object' && data !== null) {
        const event = data as Record<string, unknown>;
        if (event.kind === 'full') {
            return { kind: 'full' };
        }
        if (event.kind === 'scoped'
            && isStringArray(event.organizationIds)
            && isStringArray(event.identityIds)) {
            return {
                kind: 'scoped',
                organizationIds: event.organizationIds,
                identityIds: event.identityIds,
            };
        }
    }
    throw new Error(
        'malformed notification event: '
        + JSON.stringify(data),
    );
}
