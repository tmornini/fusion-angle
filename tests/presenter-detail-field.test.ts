import { assertMatch } from '@std/assert';
import { buildReadonlyField } from
    '../web-app/app/presenters/detail-field.ts';

// An address is one long word, and a phone is narrower.
Deno.test('a read-only value breaks where its line runs out', () => {
    assertMatch(
        buildReadonlyField('Email', 'someone@example.com').toString(),
        /<p class="text-sm break-anywhere">\s*someone@example\.com/,
    );
});
