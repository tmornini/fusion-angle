// What a person or an organization may be called, and a
// person's phone and bio, each judged on the trimmed text,
// which is what every door stores. Two may share a name: the
// id is the identity.
export const DISPLAY_NAME_MAX_LENGTH = 100;

const NAME_RULE = 'is 1 to ' + DISPLAY_NAME_MAX_LENGTH
    + ' characters on one line, with no formatting characters';
export const PERSON_NAME_REFUSED = 'a name ' + NAME_RULE;
export const ORGANIZATION_NAME_REFUSED =
    'an organization name ' + NAME_RULE;
export const AI_MEMBER_NAME_REFUSED = 'an AI member name ' + NAME_RULE;
export const SERVICE_MEMBER_NAME_REFUSED =
    'a service member name ' + NAME_RULE;

// A person's phone and bio, which enter beside the name.
// Either may be empty.
export const PHONE_MAX_LENGTH = 40;
export const BIO_MAX_LENGTH = 2000;
export const PHONE_REFUSED = 'a phone number is at most '
    + PHONE_MAX_LENGTH
    + ' characters on one line, with no formatting characters';
export const BIO_REFUSED = 'a bio is at most '
    + BIO_MAX_LENGTH.toLocaleString('en-US')
    + ' characters, with no formatting characters';

// Formatting characters, which no rule here admits but the
// bio's line feed: controls, lone surrogates, line and
// paragraph separators, and format characters, the
// bidirectional overrides among them, which reorder the text
// around what holds them. Two format characters are spelling
// and stay: U+200C, which Persian writes inside words, and
// U+200D, which joins Indic letters and emoji.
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

// The phone a door stores, or undefined when the rule
// refuses it.
export function phoneOf(text: string): string | undefined {
    const phone = text.trim();
    return [...phone].length <= PHONE_MAX_LENGTH
            && !REFUSED.test(phone)
        ? phone
        : undefined;
}

// The bio a door stores, or undefined when the rule refuses
// it. Each line is judged alone, so a line feed is the one
// formatting character it holds, and a surrogate beside one
// is still lone.
export function bioOf(text: string): string | undefined {
    const bio = text.trim();
    return [...bio].length <= BIO_MAX_LENGTH
            && !bio.split('\n').some((line) => REFUSED.test(line))
        ? bio
        : undefined;
}
