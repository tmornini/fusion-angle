import type { InboxSection } from
    './presenters/workbox-inbox.ts';

export type NextWorkOrder =
    | { readonly kind: 'open'; readonly id: string }
    | { readonly kind: 'close' };

// The row the box opens when the person's own change to the
// lists leaves it holding none of them: the first row as
// drawn that can be opened. One a transition sent on is
// passed over.
export function firstWorkOrder(
    sections: readonly InboxSection[],
    passedOver: string | null,
): string | null {
    for (const section of sections) {
        const first = section.items.find(
            (item) => item.kind === 'placed'
                && item.id !== passedOver,
        );
        if (first !== undefined) return first.id;
    }
    return null;
}

// The topmost row that can be opened, as the left box
// draws its lists: the claimed list's first, else the
// available list's first, never the work order just sent
// on. An unplaced row cannot be opened. Under Archived by
// Me neither list is drawn, so the box closes.
export function nextWorkOrder(
    sections: readonly InboxSection[],
    sentOn: string,
): NextWorkOrder {
    for (const kind of ['claimed', 'available'] as const) {
        const next = sections
            .find((section) => section.kind === kind)
            ?.items.find(
                (item) => item.kind === 'placed'
                    && item.id !== sentOn,
            );
        if (next !== undefined) {
            return { kind: 'open', id: next.id };
        }
    }
    return { kind: 'close' };
}
