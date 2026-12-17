import { assertStrictEquals } from '@std/assert';
import { cssDeclaration } from './fixtures/css-declaration.ts';

// The problems strip scrolls to reach every state. An
// ellipsis on a line that scrolls paints nothing past its
// first width.

const src = Deno.readTextFileSync(
    'web-app/app/styles/pages-flows.css',
);

Deno.test('the problems strip scrolls with no ellipsis', () => {
    assertStrictEquals(
        cssDeclaration(src, '.flow-preview-problems', 'overflow-x'),
        'auto',
    );
    assertStrictEquals(
        cssDeclaration(
            src, '.flow-preview-problems', 'text-overflow',
        ),
        undefined,
    );
});
