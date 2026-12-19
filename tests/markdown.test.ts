import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { markdownHtmlOf } from '../web-app/app/markdown.ts';
import { SafeHtml } from '../web-app/app/safe-html.ts';

function rendered(text: string): string {
    return markdownHtmlOf(text).toString();
}

Deno.test('raw HTML shows as text', () => {
    assertEquals(
        rendered('<script>alert(1)</script>'),
        '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    const mixed = rendered('a<!-- c -->b <img src=x onerror=alert(1)>');
    assertStringIncludes(mixed, '&lt;!-- c --&gt;');
    assertStringIncludes(mixed, '&lt;img');
    assert(!mixed.includes('<img'));
});

Deno.test('a link target outside the safe list is empty', () => {
    const inline = rendered(
        '[x](javascript:alert(1)) [y](data:text/html,hi)',
    );
    assertStringIncludes(inline, '<a href="">x</a>');
    assertStringIncludes(inline, '<a href="">y</a>');
    assertStringIncludes(
        rendered('[ref]\n\n[ref]: javascript:alert(1)'),
        '<a href="">ref</a>',
    );
    assertStringIncludes(
        rendered('[d][r]\n\n[r]: data:text/html,hi'),
        '<a href="">d</a>',
    );
});

Deno.test('a link keeps http, mailto, and relative targets', () => {
    const kept = rendered(
        '[z](https://example.com) [m](mailto:a@example.com) '
            + '[r](/members/)',
    );
    assertStringIncludes(kept, 'href="https://example.com"');
    assertStringIncludes(kept, 'href="mailto:a@example.com"');
    assertStringIncludes(kept, 'href="/members/"');
});

Deno.test('an image shows as its link', () => {
    const shown = rendered('![alt](https://example.com/x.png)');
    assertEquals(
        shown.trim(),
        '<p>!<a href="https://example.com/x.png">alt</a></p>',
    );
    assert(!shown.includes('<img'));
});

Deno.test('a table, strikethrough, and a bare URL render', () => {
    const table = rendered('| a | b |\n|---|:-:|\n| 1 | 2 |');
    assertStringIncludes(table, '<table>');
    assertStringIncludes(table, '<th align="center">b</th>');
    const marked = rendered('~~gone~~ and www.example.com');
    assertStringIncludes(marked, '<del>gone</del>');
    assertStringIncludes(marked, '<a href="http://www.example.com">');
});

Deno.test('a task-list box shows as typed', () => {
    assertStringIncludes(rendered('- [ ] task'), '<li>[ ] task</li>');
});

Deno.test('a character reference shows as typed', () => {
    assertEquals(
        rendered('&copy; &#x202E; &rlm;').trim(),
        '<p>&amp;copy; &amp;#x202E; &amp;rlm;</p>',
    );
});

Deno.test('emphasis renders', () => {
    assertEquals(
        rendered('**bold**').trim(),
        '<p><strong>bold</strong></p>',
    );
});

Deno.test('the result is SafeHtml', () => {
    assert(markdownHtmlOf('x') instanceof SafeHtml);
});
