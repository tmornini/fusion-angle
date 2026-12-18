// The names every door's test reads, written with escapes so
// a reader can see what each one holds.
const LETTER = 'a';

// A letter each side of one character that must refuse.
function between(character: string): string {
    return LETTER + character + LETTER;
}

export const NAMES_ACCEPTED: readonly string[] = [
    'Acme',
    "O'Brien",
    '3M',
    LETTER.repeat(100),
    '\u{1F600}'.repeat(100),
    // A Persian given name, with U+200C inside the word.
    '\u0639\u0644\u06cc\u200c\u0631\u0636\u0627',
    // A woman technologist, joined by U+200D, then a word.
    '\u{1F469}\u200d\u{1F4BB} Studio',
];

export const NAMES_REFUSED: readonly string[] = [
    '',
    '  ',
    LETTER.repeat(101),
    between('\n'),
    between('\u0000'),
    between('\u2028'),
    between('\u202e'),
    between('\u200f'),
    between('\u2066'),
    between('\u200b'),
    between('\u00ad'),
    between('\ufeff'),
    between('\u061c'),
    between('\u{E0041}'),
    'a\ud800a',
    '\u200c',
    '\u115f',
    '\u3164',
    '\uffa0',
    '\u2800',
];
