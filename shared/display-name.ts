// What a person or an organization may be called, judged on
// the trimmed text, which is what every door stores. Two may
// share a name: the id is the identity.
export const DISPLAY_NAME_MAX_LENGTH = 100;

const RULE = 'is 1 to ' + DISPLAY_NAME_MAX_LENGTH
    + ' characters on one line, with no formatting characters';
export const PERSON_NAME_REFUSED = 'a name ' + RULE;
export const ORGANIZATION_NAME_REFUSED =
    'an organization name ' + RULE;
export const AI_MEMBER_NAME_REFUSED = 'an AI member name ' + RULE;
export const SERVICE_MEMBER_NAME_REFUSED =
    'a service member name ' + RULE;

// Controls, lone surrogates, line and paragraph separators,
// and format characters: the bidirectional overrides among
// them, which reorder the text around a name. Two format
// characters are spelling and stay: U+200C, which Persian
// writes inside words, and U+200D, which joins Indic letters
// and emoji.
const REFUSED =
    /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]|(?![\u200c\u200d])\p{Cf}/u;
// A letter, a digit, a mark of punctuation, or a symbol that
// shows. Unicode counts four blanks among those, the Hangul
// fillers U+115F, U+3164, and U+FFA0, which are ignorable,
// and the braille blank, U+2800. A name of blanks and
// joiners alone is refused.
const VISIBLE =
    /(?![\p{DI}\u2800])[\p{L}\p{N}\p{P}\p{S}]/u;

// The name a door stores, or undefined when the rule
// refuses it.
export function displayNameOf(text: string): string | undefined {
    const name = text.trim();
    return [...name].length <= DISPLAY_NAME_MAX_LENGTH
            && VISIBLE.test(name)
            && !REFUSED.test(name)
        ? name
        : undefined;
}
