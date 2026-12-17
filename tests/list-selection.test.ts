import { assertEquals } from '@std/assert';
import {
    gestureOf,
    nextSelection,
} from '../web-app/app/list-selection.ts';

const ORDER = ['a', 'b', 'c', 'd', 'e'];

const PLAIN = { shiftKey: false, metaKey: false, ctrlKey: false };

Deno.test(
    'a plain click selects one, Shift a range, Cmd or Ctrl toggles',
    () => {
        assertEquals(gestureOf(PLAIN), 'one');
        assertEquals(gestureOf({ ...PLAIN, shiftKey: true }), 'range');
        assertEquals(gestureOf({ ...PLAIN, metaKey: true }), 'toggle');
        assertEquals(gestureOf({ ...PLAIN, ctrlKey: true }), 'toggle');
        assertEquals(
            gestureOf({ ...PLAIN, shiftKey: true, metaKey: true }),
            'range',
        );
    },
);

Deno.test('one selects the row alone', () => {
    assertEquals(nextSelection(ORDER, ['a', 'c'], 'a', 'd', 'one'), ['d']);
});

Deno.test('a range joins every row from the anchor, either way', () => {
    assertEquals(
        nextSelection(ORDER, ['b'], 'b', 'd', 'range'),
        ['b', 'c', 'd'],
    );
    assertEquals(
        nextSelection(ORDER, ['d'], 'd', 'b', 'range'),
        ['b', 'c', 'd'],
    );
});

Deno.test('a range keeps rows already selected outside it', () => {
    assertEquals(
        nextSelection(ORDER, ['a', 'd'], 'd', 'e', 'range'),
        ['a', 'd', 'e'],
    );
});

Deno.test('a range with no anchor drawn selects the row alone', () => {
    assertEquals(nextSelection(ORDER, [], null, 'c', 'range'), ['c']);
    assertEquals(nextSelection(ORDER, [], 'gone', 'c', 'range'), ['c']);
});

Deno.test('a toggle adds or removes one row, in list order', () => {
    assertEquals(
        nextSelection(ORDER, ['d'], 'd', 'b', 'toggle'),
        ['b', 'd'],
    );
    assertEquals(
        nextSelection(ORDER, ['b', 'd'], 'd', 'b', 'toggle'),
        ['d'],
    );
});
