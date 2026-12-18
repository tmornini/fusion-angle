// Shared status-filter toggle for list
// presenters. Ideas, Projects, and Records carry
// the same shape:
// Filter<S> = { kind: 'all' }
//   | { kind: 'filtered'; statuses: readonly S[] }
// and the same toggle behavior: each status chip
// is a switch of its own. A click presses its
// status beside any already pressed, or releases
// it; releasing the last returns all.

export type StatusFilter<S> =
    | { kind: 'all' }
    | { kind: 'filtered'; statuses: readonly S[] };

export function toggleStatusFilter<S>(
    current: StatusFilter<S>,
    status: S,
): StatusFilter<S> {
    const pressed = current.kind === 'filtered'
        ? current.statuses
        : [];
    const statuses = pressed.includes(status)
        ? pressed.filter(s => s !== status)
        : [...pressed, status];
    return statuses.length === 0
        ? { kind: 'all' }
        : { kind: 'filtered', statuses };
}
