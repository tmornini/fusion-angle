import { $inputRequired, populateIcons } from './dom.ts';
import { ICON_SIZE, iconSearch } from './icons.ts';
import { QUERY_TEXT_MAX_LENGTH } from
    '../../shared/search-match.ts';

// The search box over a list page's list: its icon, its
// length bound, and each edit handed to the page, which
// narrows the list it already holds.
export function bindListSearch(
    inputSelector: string,
    iconSelector: string,
    onText: (text: string) => void,
    signal: AbortSignal,
): void {
    const input = $inputRequired(inputSelector, document);
    input.maxLength = QUERY_TEXT_MAX_LENGTH;
    populateIcons([
        [iconSelector, iconSearch(ICON_SIZE.base, '')],
    ]);
    input.addEventListener(
        'input', () => onText(input.value), { signal },
    );
}
