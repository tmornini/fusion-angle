import { assertStrictEquals } from '@std/assert';
import { cssDeclaration } from './fixtures/css-declaration.ts';

// A chat message's Markdown as the Workbox's stylesheet shows
// it: a typed line feed in a paragraph is a break, the hard
// break's own <br> is not a second one, and a code block
// scrolls inside its message.

const CSS = Deno.readTextFileSync(
    'web-app/app/styles/pages-workbox.css',
);

Deno.test('a message\'s paragraph shows its line feeds', () => {
    assertStrictEquals(
        cssDeclaration(CSS, '.chat-message-text p', 'white-space'),
        'pre-line',
    );
});

Deno.test('a hard break in a message shows no <br>', () => {
    assertStrictEquals(
        cssDeclaration(CSS, '.chat-message-text p br', 'display'),
        'none',
    );
});

Deno.test('a message\'s code block scrolls on its own', () => {
    assertStrictEquals(
        cssDeclaration(CSS, '.chat-message-text pre', 'overflow-x'),
        'auto',
    );
});
