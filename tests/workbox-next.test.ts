import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    firstWorkOrder,
    nextWorkOrder,
} from '../web-app/app/workbox-next.ts';
import {
    inboxSectionsOf,
    type InboxItem,
    type InboxLists,
    type InboxSection,
} from '../web-app/app/presenters/workbox-inbox.ts';
import { NO_PILL } from
    '../web-app/app/presenters/workbox-pills.ts';

function placed(id: string, flowName: string): InboxItem {
    return {
        kind: 'placed',
        id,
        flowName,
        nodeId: 'n-review',
        stateName: 'Review',
        transitionerName: null,
        claimedByName: null,
        lastTransitionedAt: '2026-04-01T12:00:00.000000Z',
        completed: false,
        taskInstructions: '',
    };
}

function unplaced(id: string): InboxItem {
    return {
        kind: 'unplaced',
        id,
        flowName: 'Onboarding',
        transitionerName: null,
        claimedByName: null,
        lastTransitionedAt: '2026-04-01T12:00:00.000000Z',
    };
}

function drawn(
    claimed: InboxItem[],
    available: InboxItem[],
): InboxSection[] {
    return [
        { kind: 'claimed', items: claimed },
        { kind: 'available', items: available },
    ];
}

const LISTS: InboxLists = {
    claimed: [
        placed('c-1', 'Billing'),
        placed('c-2', 'Onboarding'),
    ],
    available: [
        placed('a-1', 'Billing'),
        placed('a-2', 'Onboarding'),
    ],
    archivedByMe: [placed('r-1', 'Onboarding')],
};

Deno.test('the topmost claimed row opens next', () => {
    assertEquals(
        nextWorkOrder(inboxSectionsOf(LISTS, NO_PILL), 'sent'),
        { kind: 'open', id: 'c-1' },
    );
});

Deno.test(
    'with no claimed row the topmost available opens',
    () => {
        assertEquals(
            nextWorkOrder(
                drawn([], [placed('a-1', 'Billing')]), 'sent',
            ),
            { kind: 'open', id: 'a-1' },
        );
    },
);

Deno.test('the work order sent on never opens', () => {
    assertEquals(
        nextWorkOrder(
            drawn(
                [placed('sent', 'Billing')],
                [placed('a-1', 'Billing')],
            ),
            'sent',
        ),
        { kind: 'open', id: 'a-1' },
    );
    assertEquals(
        nextWorkOrder(drawn([], [placed('sent', 'Billing')]), 'sent'),
        { kind: 'close' },
    );
});

Deno.test('a row that cannot be opened is passed over', () => {
    assertEquals(
        nextWorkOrder(
            drawn([unplaced('u-1'), placed('c-2', 'Billing')], []),
            'sent',
        ),
        { kind: 'open', id: 'c-2' },
    );
});

Deno.test('with no row to open the box closes', () => {
    assertEquals(
        nextWorkOrder(drawn([], []), 'sent'),
        { kind: 'close' },
    );
});

Deno.test('under a flow pill its flow\'s first row opens', () => {
    assertEquals(
        nextWorkOrder(
            inboxSectionsOf(LISTS, {
                kind: 'flow', flowName: 'Onboarding',
            }),
            'sent',
        ),
        { kind: 'open', id: 'c-2' },
    );
});

Deno.test(
    'under Claimed by Me there is no available row to fall'
    + ' back to',
    () => {
        const lists: InboxLists = {
            claimed: [],
            available: [placed('a-1', 'Billing')],
            archivedByMe: [],
        };
        assertEquals(
            nextWorkOrder(
                inboxSectionsOf(lists, { kind: 'claimed' }),
                'sent',
            ),
            { kind: 'close' },
        );
    },
);

Deno.test(
    'under Archived by Me neither list is drawn, so the box'
    + ' closes',
    () => {
        assertEquals(
            nextWorkOrder(
                inboxSectionsOf(LISTS, { kind: 'archivedByMe' }),
                'sent',
            ),
            { kind: 'close' },
        );
    },
);

Deno.test('the first drawn row that opens is the box\'s', () => {
    assertStrictEquals(
        firstWorkOrder(
            drawn([unplaced('u-1')], [placed('a-1', 'Billing')]),
            null,
        ),
        'a-1',
    );
    assertStrictEquals(
        firstWorkOrder(
            inboxSectionsOf(LISTS, { kind: 'archivedByMe' }),
            null,
        ),
        'r-1',
    );
    assertStrictEquals(firstWorkOrder(drawn([], []), null), null);
});

Deno.test('a first row that was sent on is passed over', () => {
    assertStrictEquals(
        firstWorkOrder(
            drawn([], [placed('sent', 'Billing')]), 'sent',
        ),
        null,
    );
});
