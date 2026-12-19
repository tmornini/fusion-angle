import { assertEquals } from '@std/assert';
import {
    bioOf,
    chatTextOf,
    displayNameOf,
    phoneOf,
} from '../shared/text-rules.ts';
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

Deno.test('a phone and a bio come back trimmed', () => {
    assertEquals(phoneOf(' 1 '), '1');
    assertEquals(phoneOf(''), '');
    assertEquals(bioOf('\n a \n'), 'a');
    assertEquals(bioOf(''), '');
});

Deno.test('a chat text comes back as sent', () => {
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    for (const text of [
        '  four\n',
        '\tcode',
        'a\nb',
        family,
        '日本語',
        '<b>x</b>',
        'x'.repeat(3000),
    ]) {
        assertEquals(chatTextOf(text), text);
    }
});

Deno.test('a chat text is refused', () => {
    const scotland = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}'
        + '\u{e0063}\u{e0074}\u{e007f}';
    for (const text of [
        '',
        '   ',
        '\n\t',
        '\u200d',
        '\u3164',
        'x'.repeat(3001),
        'a\r\nb',
        'a\u200bb',
        'a\u00adb',
        'a\ufeffb',
        'a\u200eb',
        'a\u0600b',
        scotland,
        'a\u2028b',
        // A tab must not join the halves of a lone surrogate.
        'a\ud83d\t\ude00',
    ]) {
        assertEquals(chatTextOf(text), undefined, JSON.stringify(text));
    }
});

Deno.test('the chat cap counts code points', () => {
    assertEquals(
        chatTextOf('\u{1f600}'.repeat(3000)),
        '\u{1f600}'.repeat(3000),
    );
    assertEquals(chatTextOf('\u{1f600}'.repeat(3001)), undefined);
});
