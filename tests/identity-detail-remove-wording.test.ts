import {
    assert,
    assertMatch,
    assertNotMatch,
} from '@std/assert';

// Spec decision 13: until the eraser ships, the page says
// personal information is removed from the application,
// never erased or deleted.
const PAGE = Deno.readTextFileSync('web-app/identities/index.html');
const SOURCE = Deno.readTextFileSync('web-app/identities/identity-panel.ts');

// The remove dialog's markup, from its open tag to its close.
function removeDialog(): string {
    const start = PAGE.indexOf('<dialog id="confirm-remove-dialog"');
    assert(start >= 0, 'no remove dialog');
    const end = PAGE.indexOf('</dialog>', start);
    assert(end > start, 'remove dialog never closes');
    return PAGE.slice(start, end);
}

// The visible text of markup: tags dropped, space collapsed.
function visibleText(markup: string): string {
    return markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

Deno.test('the remove dialog asks to remove personal information',
() => {
    const text = visibleText(removeDialog());
    assertMatch(text, /Remove personal information\?/);
    assertMatch(text, /removed from the application/);
    assertNotMatch(text, /eras|delet/i);
});

Deno.test('the remove dialog confirms with Remove', () => {
    assertMatch(
        removeDialog(),
        /data-action="confirm-remove">\s*Remove\s*<\/button>/,
    );
});

Deno.test('removing PII toasts in the remove wording', () => {
    assertMatch(
        SOURCE, /showToast\(removeFailedWords\(err\), 'error'\)/,
    );
    assertMatch(
        SOURCE,
        /showToast\('Personal information removed', 'success'\)/,
    );
    for (const toast of SOURCE.matchAll(/showToast\('([^']*)'/g)) {
        assertNotMatch(toast[1]!, /eras/i);
    }
});
