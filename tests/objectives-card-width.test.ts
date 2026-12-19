import { assertEquals, assertStrictEquals } from '@std/assert';
import { cssDeclaration } from './fixtures/css-declaration.ts';

// C4 / K27 covenant: from 768px the Objectives box fills the
// remaining width beside the stacked gauge column, at
// matching height; under it the two stack full width. The
// page's own sheet loads after responsive.css and wins over
// it, so both layouts live in the page's sheet.

const dashboardSrc = Deno.readTextFileSync(
    'web-app/app/styles/pages-dashboard.css',
);
const FROM_MD = '\n@media (min-width: 768px) {';
const [anyWidth = '', fromMd = ''] = dashboardSrc.split(FROM_MD);
// The block's rules, at the margin cssDeclaration reads.
const wideRules = fromMd.replaceAll('\n    ', '\n');

const GRID = '.dashboard-overview-grid';
const CARD = '.dashboard-overview-objectives'
    + ' .objective-aggregates-card';

Deno.test('the Objectives card fills its grid column', () => {
    assertEquals(cssDeclaration(anyWidth, CARD, 'width'), '100%');
});

Deno.test('the overview stands in one column on a phone', () => {
    assertEquals(
        cssDeclaration(anyWidth, GRID, 'grid-template-columns'),
        'minmax(0, 1fr)',
    );
    assertEquals(
        cssDeclaration(anyWidth, CARD, 'height'), undefined,
    );
});

Deno.test('from 768px the card stands beside the gauges', () => {
    assertEquals(
        cssDeclaration(wideRules, GRID, 'grid-template-columns'),
        'minmax(16.25rem, 20rem) 1fr',
    );
    assertEquals(cssDeclaration(wideRules, CARD, 'height'), '100%');
});

Deno.test('no other sheet lays the overview grid out', () => {
    const responsive = Deno.readTextFileSync(
        'web-app/app/styles/responsive.css',
    );
    assertStrictEquals(responsive.includes(GRID), false);
});
