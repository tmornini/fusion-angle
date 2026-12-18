import { assertEquals } from '@std/assert';
import {
    displayNameOf,
} from '../shared/display-name.ts';
import {
    NAMES_ACCEPTED,
    NAMES_REFUSED,
} from './fixtures/display-names.ts';

Deno.test('each accepted name comes back trimmed', () => {
    for (const name of NAMES_ACCEPTED) {
        assertEquals(displayNameOf(' ' + name + ' '), name);
        assertEquals(displayNameOf(name), name);
    }
});

Deno.test('each refused name is undefined', () => {
    for (const name of NAMES_REFUSED) {
        assertEquals(displayNameOf(name), undefined, name);
    }
});

Deno.test('the trimmed text is what is judged', () => {
    assertEquals(displayNameOf('Acme\n'), 'Acme');
});
