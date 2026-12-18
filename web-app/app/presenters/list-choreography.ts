import { html, type SafeHtml } from '../safe-html.ts';
import type { StatusFilter } from './list-filter.ts';
import { searchMatchOf } from '../../../shared/search-match.ts';

// The list presenters' shared badge choreography: group the
// items by state, render one badge per present group in `order`,
// dimming groups that are not pressed while any is. The per-entity
// badge builder is injected, so each presenter keeps its own
// STATE config private — the process is shared, the participants
// vary. Free functions, never a base class.
export function buildStateFilterBadges<T, S extends string>(
    items: readonly T[],
    groupOf: (item: T) => S,
    order: readonly S[],
    filter: StatusFilter<S>,
    buildBadge: (item: T, isActive: boolean | null) => SafeHtml,
): SafeHtml {
    const groups = Object.groupBy(items, groupOf);
    const badges = order
        .map(s => ({ state: s, items: groups[s] }))
        .filter(g => g.items && g.items.length > 0)
        .map(g => buildBadge(
            g.items![0]!,
            filter.kind === 'all'
                ? null
                : filter.statuses.includes(g.state),
        ));
    return html`${badges}`;
}

// The items the search box's text matches, in their own
// order, so a search never reshuffles the list; every item
// while the box is empty.
export function searchedItems<T>(
    items: readonly T[],
    text: string,
    fieldsOf: (item: T) => readonly string[],
): readonly T[] {
    if (text.trim() === '') return items;
    return items.filter(
        item => searchMatchOf(text, fieldsOf(item)).kind
            === 'matched',
    );
}

// The list presenters' shared list choreography: keep the items
// matching any pressed status (all when none is), sort
// by the injected strategy, render each. matchesStatus, the
// sort, and the renderer are injected — composition.
export function filteredSortedList<T, S>(
    items: readonly T[],
    filter: StatusFilter<S>,
    matchesStatus: (item: T, status: S) => boolean,
    sort: (items: readonly T[]) => T[],
    render: (item: T) => SafeHtml,
): SafeHtml {
    const filtered = filter.kind === 'filtered'
        ? items.filter(i => filter.statuses.some(
            s => matchesStatus(i, s),
        ))
        : items;
    return html`${sort(filtered).map(render)}`;
}
