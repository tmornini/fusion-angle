import {
    assertNotStrictEquals, assertStrictEquals,
} from '@std/assert';
import { controlName, isUnder } from '../web-app/app/card-picker.ts';

// A 24px gap parts the two sides.
const LIST = { left: 288, right: 555 };

Deno.test('a panel past the list\'s right edge is beside it', () => {
    assertStrictEquals(
        isUnder(LIST, { left: 579, right: 992 }), false,
    );
});

Deno.test('a panel that starts where its list does is under it', () => {
    assertStrictEquals(
        isUnder({ left: 288, right: 992 }, { left: 288, right: 992 }),
        true,
    );
});

Deno.test('a panel flush against its list is beside it', () => {
    assertStrictEquals(
        isUnder(LIST, { left: 555, right: 992 }), false,
    );
});

// A control as a panel holds one: its attributes, in a row
// that may name an item.
function control(
    attributes: Record<string, string>,
    row?: Record<string, string>,
): Element {
    const named = (of: Record<string, string>) => Object
        .entries(of).map(([name, value]) => ({ name, value }));
    return {
        id: attributes['id'] ?? '',
        attributes: named(attributes),
        parentElement: row === undefined
            ? null
            : { attributes: named(row), parentElement: null },
    } as unknown as Element;
}

const PANEL = {} as Element;

Deno.test('a control\'s id names it before its attributes', () => {
    assertStrictEquals(
        controlName(
            control({ 'id': 'idea-edit-btn', 'data-action': 'edit' }),
            PANEL,
        ),
        '#idea-edit-btn',
    );
});

Deno.test('a row\'s item tells its controls from another row\'s', () => {
    const edit = { 'data-action': 'edit', 'aria-label': 'Edit' };
    const one = controlName(
        control(edit, { 'data-objective-id': 'one' }), PANEL,
    );
    const two = controlName(
        control(edit, { 'data-objective-id': 'two' }), PANEL,
    );
    assertNotStrictEquals(one, two);
    assertStrictEquals(
        one,
        controlName(
            control(edit, { 'data-objective-id': 'one' }), PANEL,
        ),
    );
});

Deno.test('a control that carries no name has none', () => {
    assertStrictEquals(
        controlName(control({ 'class': 'btn btn-primary' }), PANEL),
        null,
    );
});

Deno.test('a name that only ends in the letters is no item\'s', () => {
    const edit = { 'data-action': 'edit' };
    assertStrictEquals(
        controlName(control(edit, { 'data-valid': 'yes' }), PANEL),
        controlName(control(edit), PANEL),
    );
});
