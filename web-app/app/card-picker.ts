import { $, $$, $required, getRequiredAttribute } from './dom.ts';
import { getHref, putAddress } from './adapters/location.ts';
import { itemAddress } from './item-address.ts';
import { showToast } from './toast.ts';

// Said when a pick finds an open form holding the panel.
const EDITING_NOTICE = 'Save or cancel your changes first';
// A card's title link, which holds focus for its card.
const TITLE_LINK = 'a[href]';
// The reorder handle, whose arrow keys move its card.
const REORDER_HANDLE = '.drag-handle';

// A side's left and right edges, as the viewport sees them.
export type Edges = {
    readonly left: number;
    readonly right: number;
};

// Whether a panel sits under its list: beside it, the panel
// starts at or past the list's right edge.
export function isUnder(list: Edges, panel: Edges): boolean {
    return panel.left < list.right;
}

// A repaint may remove the control that held focus inside a
// panel. The panel takes it then, since no repaint replaces
// the panel, so focus never falls to <body>. Focus held
// anywhere else, on a list card among them, stays there.
export function repaintPanel<T>(
    panel: HTMLElement,
    repaint: () => T,
): T {
    const held = panel.contains(document.activeElement);
    const painted = repaint();
    if (held && !panel.contains(document.activeElement)) {
        panel.focus({ preventScroll: true });
    }
    return painted;
}

// The part of a panel that scrolls under its heading
// (components-list-detail.css).
const PANEL_BODY = '.list-detail-body';
// An attribute that names the item a row or a card holds.
const NAMES_ITEM = /^data-(?:[a-z-]+-)?id$/;

// What names a control across a repaint: its id, or the data
// attributes and the label it carries, within the row or
// card that names its item. Null where it carries none.
export function controlName(
    control: Element, panel: Element,
): string | null {
    if (control.id !== '') return '#' + control.id;
    const names = [...control.attributes]
        .filter((a) => a.name.startsWith('data-')
            || a.name === 'aria-label')
        .map((a) => `${a.name}=${a.value}`);
    if (names.length === 0) return null;
    let at = control.parentElement;
    while (at !== null && at !== panel) {
        const item = [...at.attributes]
            .find((a) => NAMES_ITEM.test(a.name));
        if (item !== undefined) {
            return [item.value, ...names].join('\n');
        }
        at = at.parentElement;
    }
    return names.join('\n');
}

// The one control of a kind a name fits in a panel, or null:
// a name that fits two tells neither apart.
function controlNamed(
    panel: HTMLElement, kind: string, name: string,
): HTMLElement | null {
    const fits = $$(kind, panel)
        .filter((each) => controlName(each, panel) === name);
    return fits.length === 1 ? fits[0]! : null;
}

// A painted panel, read again and painted over in place: its
// body stays scrolled where it was, and focus on a control
// goes to the one the repaint draws in its place. Where it
// draws none, or one disabled, the panel takes focus, as
// repaintPanel gives it.
export function repaintInPlace(
    panel: HTMLElement, repaint: () => void,
): void {
    const scrolled = $(PANEL_BODY, panel)?.scrollTop ?? 0;
    const active = document.activeElement;
    const held = active !== null && active !== panel
        && panel.contains(active)
        ? active
        : null;
    const name = held === null ? null : controlName(held, panel);
    repaintPanel(panel, repaint);
    const body = $(PANEL_BODY, panel);
    if (body !== null) body.scrollTop = scrolled;
    if (held === null || name === null || held.isConnected) return;
    controlNamed(panel, held.localName, name)
        ?.focus({ preventScroll: true });
}

// What binds a picker to a page: its two sides, and what
// only the page knows of the item its panel holds.
export type CardPicking = {
    // The element the cards are drawn in.
    readonly list: HTMLElement;
    // Where the open item is painted.
    readonly panel: HTMLElement;
    // The attribute a card names its item's id in.
    readonly cardAttribute: string;
    // The id of the item the panel holds, or null.
    readonly openId: () => string | null;
    // Whether opening another item would drop something the
    // person typed or moved.
    readonly holdsInput: () => boolean;
    // What a pick does with the picked card's id.
    readonly pick: (id: string) => void;
};

// The list side of a page that shows a list beside the item
// it opens: a click or the arrow keys pick a card, and the
// card whose item the panel holds is marked.
export class CardPicker {
    readonly #picking: CardPicking;

    constructor(picking: CardPicking, signal: AbortSignal) {
        this.#picking = picking;
        picking.list.addEventListener('click', (e) => {
            this.#onClick(e);
        }, { signal });
        picking.list.addEventListener('keydown', (e) => {
            this.#onKey(e);
        }, { signal });
    }

    // The card whose item the panel holds carries
    // aria-current; no other card does.
    markOpen(): void {
        const openId = this.#picking.openId();
        for (const card of this.#cards()) {
            if (this.#idOf(card) === openId) {
                card.setAttribute('aria-current', 'true');
            } else {
                card.removeAttribute('aria-current');
            }
        }
    }

    // The first card's id as the list draws them, or null
    // with none drawn.
    firstId(): string | null {
        const card = $(this.#cardSelector(), this.#picking.list);
        return card === null ? null : this.#idOf(card);
    }

    // A repaint replaces the cards: a card that held focus
    // hands it to its item's card, if that is still drawn.
    repaintCards(repaint: () => void): void {
        const active = document.activeElement;
        const held = active !== null
            && this.#picking.list.contains(active)
            ? active.closest<HTMLElement>(this.#cardSelector())
            : null;
        const heldId = held === null ? null : this.#idOf(held);
        repaint();
        if (heldId === null) return;
        const card = this.#cards().find(
            (each) => this.#idOf(each) === heldId,
        );
        if (card !== undefined) {
            focusCard(card, { preventScroll: true });
        }
    }

    // Whether the panel sits under the list, a scroll away
    // from the card just picked. The layout answers, so no
    // breakpoint is named twice.
    panelIsUnder(): boolean {
        return isUnder(
            this.#picking.list.getBoundingClientRect(),
            this.#picking.panel.getBoundingClientRect(),
        );
    }

    // What a pick does on a page that opens one item at a
    // time. An open form keeps its item, and says so. Any
    // other item opens, names itself in the address, and
    // marks its card. A panel under the list is scrolled to,
    // even for the item it already holds.
    pickBeside(
        id: string,
        holdsForm: () => boolean,
        open: (id: string) => void,
    ): void {
        if (id !== this.#picking.openId()) {
            if (holdsForm()) {
                showToast(EDITING_NOTICE, 'info');
                return;
            }
            open(id);
            putAddress(itemAddress(getHref(), id));
            this.markOpen();
        }
        this.showPanel();
    }

    // A panel under the list is scrolled to.
    showPanel(): void {
        if (this.panelIsUnder()) {
            this.#picking.panel.scrollIntoView({ block: 'start' });
        }
    }

    // A plain click picks the card. A modified click on its
    // title follows the link, as any link does, and a button
    // in the card, its reorder handle among them, keeps its
    // own click.
    #onClick(e: MouseEvent): void {
        if (!(e.target instanceof Element)) return;
        if (e.target.closest('button')) return;
        const card = e.target.closest<HTMLElement>(
            this.#cardSelector(),
        );
        if (card === null) return;
        if (e.target.closest(TITLE_LINK) && isModified(e)) return;
        e.preventDefault();
        // The arrow keys walk on from the card that holds focus.
        focusCard(card, { preventScroll: true });
        this.#picking.pick(this.#idOf(card));
    }

    // Up and down walk the cards as the list draws them,
    // stopping at either end. Each step picks its card,
    // except where opening it would cost the person
    // something: input the panel holds, or a scroll away
    // from the list. There only focus moves, and Enter
    // picks. The reorder handle's arrows move its card.
    #onKey(e: KeyboardEvent): void {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if (isModified(e)) return;
        if (!(e.target instanceof Element)) return;
        if (e.target.closest(REORDER_HANDLE)) return;
        const card = e.target.closest<HTMLElement>(
            this.#cardSelector(),
        );
        if (card === null) return;
        e.preventDefault();
        const cards = this.#cards();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const next = cards[cards.indexOf(card) + step];
        if (next === undefined) return;
        focusCard(next, {});
        if (this.panelIsUnder() || this.#picking.holdsInput()) {
            return;
        }
        this.#picking.pick(this.#idOf(next));
    }

    #cardSelector(): string {
        return `[${this.#picking.cardAttribute}]`;
    }

    #cards(): HTMLElement[] {
        return $$(this.#cardSelector(), this.#picking.list);
    }

    #idOf(card: Element): string {
        return getRequiredAttribute(
            card, this.#picking.cardAttribute,
        );
    }
}

function focusCard(card: HTMLElement, options: FocusOptions): void {
    $required(TITLE_LINK, card).focus(options);
}

function isModified(e: MouseEvent | KeyboardEvent): boolean {
    return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}
