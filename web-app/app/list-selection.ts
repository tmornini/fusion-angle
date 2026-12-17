import { $$, getRequiredAttribute } from './dom.ts';
import {
    html, setHtml, trusted, type SafeHtml,
} from './safe-html.ts';
import {
    closeDialog,
    handleDialogClick,
    isDialogOpen,
    openDialog,
} from './dialog.ts';
import { reportFault } from './error-helpers.ts';
import { showToast } from './toast.ts';
import { sessionContext } from './client.ts';
import { groupPositions } from './drag-reorder-positions.ts';

// Selecting many rows of a list and acting on them at once.
// One rule on every list that offers it: a click selects
// one (and opens it, as before), Shift-click selects every
// row from the last one clicked, and Cmd- or Ctrl-click
// adds or removes one. On a card's title, a modified click
// stays the link's. Shift with the arrow keys does what
// Shift-click does. With two or more selected, a bar of the
// actions that make sense for them floats at the bottom of
// the page. The open item stays the single selection: a
// group is on top of it, not instead of it.

// The dialog that confirms an action that asks, as the
// action asks for one item.
const CONFIRM_DIALOG = 'list-selection-confirm';
// A card's title link, which holds focus for its card.
const TITLE_LINK = 'a[href]';
// The reorder handle, whose arrow keys move its card.
const REORDER_HANDLE = '.drag-handle';
// What a click may land on without ending a group: the
// bar acting on it, its dialog, and the toasts it raised.
const KEEPS_GROUP = '.list-selection, #toast-container';

export type SelectGesture = 'one' | 'range' | 'toggle';

export function gestureOf(
    e: Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>,
): SelectGesture {
    if (e.shiftKey) return 'range';
    if (e.metaKey || e.ctrlKey) return 'toggle';
    return 'one';
}

// The selection after a gesture on id: every id between
// the anchor and id joins it, id alone toggles, or id alone
// is it. order is the list's ids as drawn; the answer keeps
// that order. A range with no anchor drawn selects id alone.
export function nextSelection(
    order: readonly string[],
    selected: readonly string[],
    anchor: string | null,
    id: string,
    gesture: SelectGesture,
): string[] {
    const chosen = new Set(selected);
    const from = anchor === null ? -1 : order.indexOf(anchor);
    if (gesture === 'range' && from !== -1) {
        const to = order.indexOf(id);
        const [lo, hi] = from < to ? [from, to] : [to, from];
        for (const each of order.slice(lo, hi + 1)) {
            chosen.add(each);
        }
    } else if (gesture === 'toggle') {
        if (chosen.has(id)) chosen.delete(id);
        else chosen.add(id);
    } else {
        chosen.clear();
        chosen.add(id);
    }
    return order.filter(each => chosen.has(each));
}

// What a list calls one of its items, and many.
export type Noun = {
    readonly one: string;
    readonly many: string;
};

export function counted(n: number, noun: Noun): string {
    return `${n} ${n === 1 ? noun.one : noun.many}`;
}

// One action the bar offers. can is the app's own rule
// for one item; the bar applies it to each, and the
// action runs on those it allows.
export type MassAction<T> = {
    readonly id: string;
    // The button: "Approve".
    readonly label: string;
    // The toast once done: "Approved".
    readonly done: string;
    readonly can: (item: T) => boolean;
    // Why can refuses, for those it skips.
    readonly why: string;
    readonly run: (item: T) => Promise<unknown>;
    // What it warns before running, as it does for one
    // item; null runs at once.
    readonly warning: string | null;
    // Why a refused write leaves that item behind and goes
    // on to the next; a null answer, or none, stops there.
    readonly passOver:
        | ((
            err: unknown, item: T,
        ) => string | null | Promise<string | null>)
        | null;
    readonly danger: boolean;
};

export type ListSelecting<T> = {
    // The element the cards are drawn in.
    readonly list: HTMLElement;
    // The attribute a card names its item's id in.
    readonly cardAttribute: string;
    readonly noun: Noun;
    // The id of the item the panel holds, or null.
    readonly openId: () => string | null;
    // The items the ids name, as the page holds them.
    readonly itemsOf: (ids: readonly string[]) => readonly T[];
    readonly nameOf: (item: T) => string;
    readonly actions: readonly MassAction<T>[];
    // How the list saves one card's new position, on a
    // list people order; null on one they do not.
    readonly save:
        | ((id: string, position: number) => Promise<void>)
        | null;
    // Read the list again after a refused write: the items
    // it holds may be behind.
    readonly reread: () => void;
};

// An action waiting on its confirmation.
type Pending<T> = {
    readonly action: MassAction<T>;
    readonly items: readonly T[];
};

export class ListSelection<T> {
    readonly #selecting: ListSelecting<T>;
    readonly #root: HTMLElement;
    // The bar repaints with the list; the dialog is its own
    // element, so a repaint never closes it.
    readonly #bar: HTMLElement;
    readonly #dialog: HTMLDialogElement;
    #selected: string[] = [];
    #anchor: string | null = null;
    #pending: Pending<T> | null = null;
    #busy = false;

    constructor(selecting: ListSelecting<T>, signal: AbortSignal) {
        this.#selecting = selecting;
        const root = document.createElement('div');
        root.className = 'list-selection';
        root.hidden = true;
        const bar = document.createElement('div');
        const dialog = document.createElement('dialog');
        dialog.id = `${CONFIRM_DIALOG}-dialog`;
        dialog.className = 'dialog dialog-narrow';
        dialog.setAttribute('aria-labelledby', `${CONFIRM_DIALOG}-title`);
        dialog.setAttribute(
            'aria-describedby', `${CONFIRM_DIALOG}-message`,
        );
        // Esc, Cancel, or the backdrop: nothing runs. The
        // event is queued, so the last question's may arrive
        // after the next has opened.
        dialog.addEventListener('close', () => {
            if (dialog.open) return;
            this.#pending = null;
            // A group's bar stays as drawn: repainting it
            // here would swap a button out from under a press.
            if (!this.#isGroup()) this.#paintBar();
        }, { signal });
        root.append(bar, dialog);
        document.body.append(root);
        this.#root = root;
        this.#bar = bar;
        this.#dialog = dialog;
        signal.addEventListener('abort', () => root.remove());
        const list = selecting.list;
        // A Shift or Cmd/Ctrl click is captured, so it reaches
        // neither the card's link nor the page's picker. A
        // plain one bubbles, so the click that ends a drag,
        // which the reorder consumes, never ends a group.
        list.addEventListener('click', (e) => {
            this.#onExtendClick(e);
        }, { capture: true, signal });
        list.addEventListener('click', (e) => {
            this.#onPlainClick(e);
        }, { signal });
        // A Shift press on a card would otherwise select its
        // text from the last press to this one.
        list.addEventListener('mousedown', (e) => {
            if (!e.shiftKey) return;
            if (this.#isTitleClick(e)) return;
            if (this.#clickedCard(e) !== null) e.preventDefault();
        }, { signal });
        list.addEventListener('keydown', (e) => {
            this.#onKey(e);
        }, { signal });
        document.addEventListener('click', (e) => {
            this.#onClickAway(e);
        }, { signal });
        // Captured, so one Escape leaves one thing: the group
        // first, and an edit open in the panel on the next.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this.#isGroup()) return;
            if (isDialogOpen()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            this.clear();
        }, { capture: true, signal });
        root.addEventListener('click', (e) => {
            this.#onBarClick(e);
        }, { signal });
        addEventListener('resize', () => this.#place(), { signal });
        // A repaint replaces the cards: mark them again, and
        // drop ids no longer drawn.
        const observer = new MutationObserver(() => this.#mark());
        observer.observe(list, { childList: true, subtree: true });
        signal.addEventListener('abort', () => observer.disconnect());
    }

    // The group, in list order: empty unless two or more.
    group(): readonly string[] {
        return this.#isGroup() ? [...this.#selected] : [];
    }

    clear(): void {
        this.#selected = [];
        this.#anchor = null;
        this.#mark();
    }

    // Whether a run is writing: nothing else may start.
    busy(): boolean {
        return this.#busy;
    }

    // Move the ids to idx among the cards that stay, saving
    // each one's new position in turn. A failed save stops
    // the rest, and says how far it got.
    async moveGroup(
        ids: readonly string[], idx: number,
    ): Promise<void> {
        const save = this.#selecting.save;
        if (save === null || this.#busy) return;
        await this.#busyWhile(this.#saveMoves(save, ids, idx));
    }

    async #saveMoves(
        save: (id: string, position: number) => Promise<void>,
        ids: readonly string[],
        idx: number,
    ): Promise<void> {
        const moving = new Set(ids);
        const stay = this.#cards()
            .filter(card => !moving.has(this.#idOf(card)));
        const positions = groupPositions(
            stay.map(positionOf), idx, ids.length,
        );
        const noun = this.#selecting.noun;
        let moved = 0;
        for (const [i, id] of ids.entries()) {
            try {
                await save(id, positions[i]!);
            } catch (err) {
                this.#selecting.reread();
                reportFault(
                    sessionContext(),
                    `Moved ${moved} of ${counted(ids.length, noun)}`,
                    err,
                );
                return;
            }
            moved += 1;
        }
        showToast(`Moved ${counted(moved, noun)}`, 'success');
    }

    #isGroup(): boolean {
        return this.#selected.length > 1;
    }

    // Whether the cards stand in the order people keep: a
    // sorted, filtered or searched list draws no handles,
    // and a position read off it would be wrong.
    #isMovable(): boolean {
        return this.#selecting.save !== null && this.#cards()
            .every(card => card.querySelector(REORDER_HANDLE)
                ?.checkVisibility() === true);
    }

    #cards(): HTMLElement[] {
        return $$(
            `[${this.#selecting.cardAttribute}]`,
            this.#selecting.list,
        );
    }

    #idOf(card: Element): string {
        return getRequiredAttribute(
            card, this.#selecting.cardAttribute,
        );
    }

    #order(): string[] {
        return this.#cards().map(card => this.#idOf(card));
    }

    // The card a click lands on, unless it lands on one of
    // the card's buttons, which keep their own click.
    #clickedCard(e: MouseEvent): HTMLElement | null {
        if (!(e.target instanceof Element)) return null;
        if (e.target.closest('button')) return null;
        return e.target.closest<HTMLElement>(
            `[${this.#selecting.cardAttribute}]`,
        );
    }

    #isTitleClick(e: MouseEvent): boolean {
        return e.target instanceof Element
            && e.target.closest(TITLE_LINK) !== null;
    }

    // A modified click on a card's title is the link's, as
    // on any link (a new tab or window); elsewhere on the
    // card it selects.
    #onExtendClick(e: MouseEvent): void {
        const gesture = gestureOf(e);
        if (gesture === 'one') return;
        if (this.#isTitleClick(e)) return;
        const card = this.#clickedCard(e);
        if (card === null) return;
        e.preventDefault();
        e.stopPropagation();
        // A press on a card's body leaves focus outside the
        // list, where a Shift-arrow cannot reach it.
        card.querySelector<HTMLElement>(TITLE_LINK)
            ?.focus({ preventScroll: true });
        this.#extend(this.#idOf(card), gesture);
    }

    // A plain click selects its card alone; the picker
    // goes on to open it.
    #onPlainClick(e: MouseEvent): void {
        if (gestureOf(e) !== 'one') return;
        const card = this.#clickedCard(e);
        if (card === null) return;
        const id = this.#idOf(card);
        this.#select([id], id);
    }

    // The open item, when drawn, is where a first Shift or
    // Cmd click starts from. With none to start from, the
    // card clicked is where the next range does.
    #extend(id: string, gesture: SelectGesture): void {
        const order = this.#order();
        const held = this.#selecting.openId();
        const opened = held !== null && order.includes(held)
            ? held
            : null;
        const from = this.#selected.length === 0 && opened !== null
            ? [opened]
            : this.#selected;
        const anchor = this.#anchor ?? opened;
        this.#select(
            nextSelection(order, from, anchor, id, gesture),
            gesture === 'range' ? anchor ?? id : id,
        );
    }

    #select(ids: string[], anchor: string | null): void {
        this.#selected = ids;
        this.#anchor = anchor;
        this.#mark();
    }

    // Shift with up or down moves focus a card and selects
    // from the anchor to it. A plain arrow ends the selection:
    // the picker opens the next card, which is then the one.
    #onKey(e: KeyboardEvent): void {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if (!(e.target instanceof Element)) return;
        if (e.target.closest(REORDER_HANDLE)) return;
        const card = e.target.closest<HTMLElement>(
            `[${this.#selecting.cardAttribute}]`,
        );
        if (card === null) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (!e.shiftKey) {
            this.clear();
            return;
        }
        e.preventDefault();
        const cards = this.#cards();
        const next = cards[
            cards.indexOf(card) + (e.key === 'ArrowDown' ? 1 : -1)
        ];
        if (next === undefined) return;
        next.querySelector<HTMLElement>(TITLE_LINK)?.focus();
        this.#anchor ??= this.#idOf(card);
        this.#extend(this.#idOf(next), 'range');
    }

    // The path is read, not the target: a bar button's own
    // press repaints the bar before the click arrives here.
    #onClickAway(e: MouseEvent): void {
        if (!this.#isGroup()) return;
        const keeps = `${KEEPS_GROUP}, [${
            this.#selecting.cardAttribute}]`;
        if (e.composedPath().some(
            t => t instanceof Element && t.matches(keeps),
        )) return;
        this.clear();
    }

    // Mark each card in the group, and show the bar while
    // there is one. While a group is selected, only its
    // cards look selected (pages' CSS keys on the list's
    // data-selecting).
    #mark(): void {
        const drawn = new Set(this.#order());
        this.#selected = this.#selected.filter(id => drawn.has(id));
        if (this.#anchor !== null && !drawn.has(this.#anchor)) {
            this.#anchor = null;
        }
        const group = this.#isGroup();
        const chosen = new Set(this.#selected);
        this.#selecting.list.toggleAttribute('data-selecting', group);
        for (const card of this.#cards()) {
            card.toggleAttribute(
                'data-selected', group && chosen.has(this.#idOf(card)),
            );
        }
        this.#paintBar();
    }

    #paintBar(): void {
        const root = this.#root;
        if (!this.#isGroup()) {
            // An open confirmation outlives the group it
            // asks about only until it is answered.
            if (this.#pending === null) root.hidden = true;
            return;
        }
        const arriving = root.hidden;
        root.hidden = false;
        setHtml(this.#bar, this.#buildBar());
        if (arriving) {
            root.classList.remove('list-selection-arrive');
            void root.offsetWidth;
            root.classList.add('list-selection-arrive');
        }
        this.#place();
    }

    // Centered on the list and its panel, not the window,
    // so the sidebar never covers it. The center is the
    // one value set inline.
    #place(): void {
        const frame = this.#selecting.list.closest('.list-detail')
            ?? this.#selecting.list;
        const r = frame.getBoundingClientRect();
        const center = `${Math.round(r.left + r.width / 2)}px`;
        this.#bar.style.setProperty('--list-selection-center', center);
    }

    #buildBar(): SafeHtml {
        const s = this.#selecting;
        const items = s.itemsOf(this.#selected);
        const n = items.length;
        const what = counted(n, s.noun);
        const off = (no: boolean): SafeHtml =>
            trusted(no || this.#busy ? ' disabled' : '');
        const button = (a: MassAction<T>): SafeHtml => {
            const ok = items.filter(a.can).length;
            const label = ok === n ? a.label : `${a.label} ${ok} of ${n}`;
            const skipped = ok < n ? `${n - ok} skipped: ${a.why}` : '';
            return html`<button type="button" class="btn btn-sm ${
                a.danger ? 'btn-outline-error' : 'btn-outline'
            }" data-selection-action="${a.id}" title="${skipped}"${
                off(ok === 0)
            }>${label}</button>`;
        };
        const movable = this.#isMovable();
        const moves = !movable
            ? html``
            : html`<button type="button" class="btn btn-outline btn-sm"
                data-selection-move="top"${off(false)}
                >Move to top</button><button type="button"
                class="btn btn-outline btn-sm"
                data-selection-move="bottom"${off(false)}
                >Move to bottom</button>`;
        const hint = 'Shift-click selects a range · Cmd- or'
            + ' Ctrl-click adds or removes one'
            + (movable ? ' · drag a handle to move them' : '')
            + ' · Esc clears';
        return html`<div class="list-selection-bar" role="toolbar"
            aria-label="${what} selected">
            <span class="list-selection-count" aria-live="polite"
                ><b>${what}</b> selected</span>
            ${s.actions.filter(a => !a.danger).map(button)}
            ${moves}
            ${s.actions.filter(a => a.danger).map(button)}
            <button type="button" class="btn btn-ghost btn-sm"
                data-selection-clear>Clear</button>
            <span class="list-selection-hint">${hint}</span>
        </div>`;
    }

    #buildConfirm(pending: Pending<T>): SafeHtml {
        const what = counted(
            pending.items.length, this.#selecting.noun,
        );
        return html`<div class="dialog-header">
                <h3 class="dialog-title" id="${CONFIRM_DIALOG}-title"
                    >${pending.action.label} ${what}?</h3>
                <p class="dialog-description"
                    id="${CONFIRM_DIALOG}-message"
                    >${pending.action.warning!}</p>
                <p class="dialog-description">${
                    pending.items
                        .map(this.#selecting.nameOf).join(', ')
                }</p>
            </div>
            <div class="dialog-footer">
                <button type="button" class="btn btn-outline"
                    data-dialog-cancel="${CONFIRM_DIALOG}"
                    >Cancel</button>
                <button type="button" class="btn ${
                    pending.action.danger
                        ? 'btn-destructive'
                        : 'btn-primary'
                }" data-selection-confirm>${
                    pending.action.label
                }</button>
            </div>`;
    }

    #onBarClick(e: MouseEvent): void {
        if (!(e.target instanceof Element)) return;
        if (handleDialogClick(e.target, e)) return;
        const control = e.target.closest<HTMLElement>(
            '[data-selection-action], [data-selection-move],'
            + ' [data-selection-clear], [data-selection-confirm]',
        );
        if (control === null) return;
        if (control.hasAttribute('data-selection-clear')) {
            this.clear();
            return;
        }
        if (control.hasAttribute('data-selection-confirm')) {
            const pending = this.#pending;
            closeDialog(CONFIRM_DIALOG);
            if (pending !== null) {
                void this.#runAll(pending.action, pending.items);
            }
            return;
        }
        const move = control.getAttribute('data-selection-move');
        if (move !== null) {
            const ids = [...this.#selected];
            const stay = this.#order().length - ids.length;
            void this.moveGroup(ids, move === 'top' ? 0 : stay);
            return;
        }
        const id = getRequiredAttribute(
            control, 'data-selection-action',
        );
        const action = this.#selecting.actions
            .find(a => a.id === id)!;
        const items = this.#selecting
            .itemsOf(this.#selected).filter(action.can);
        if (items.length === 0) return;
        if (action.warning === null) {
            void this.#runAll(action, items);
            return;
        }
        const pending = { action, items };
        this.#pending = pending;
        setHtml(this.#dialog, this.#buildConfirm(pending));
        openDialog(CONFIRM_DIALOG);
    }

    async #busyWhile(work: Promise<void>): Promise<void> {
        this.#busy = true;
        this.#paintBar();
        try {
            await work;
        } finally {
            this.#busy = false;
            this.#paintBar();
        }
    }

    // Each item in turn. A refusal stops the rest unless
    // the action passes over it; the toast says how far
    // the run got.
    #runAll(
        action: MassAction<T>, items: readonly T[],
    ): Promise<void> {
        const all = counted(items.length, this.#selecting.noun);
        return this.#busyWhile((async () => {
            let done = 0;
            const passed: string[] = [];
            for (const item of items) {
                const name = this.#selecting.nameOf(item);
                try {
                    await action.run(item);
                } catch (err) {
                    let fault: unknown = err;
                    try {
                        const why =
                            await action.passOver?.(err, item) ?? null;
                        if (why !== null) {
                            passed.push(`${name} (${why})`);
                            continue;
                        }
                    } catch (readFault) {
                        fault = readFault;
                    }
                    this.#selecting.reread();
                    reportFault(
                        sessionContext(),
                        `${action.done} ${done} of ${all};`
                        + ` stopped at ${name}`,
                        fault,
                    );
                    return;
                }
                done += 1;
            }
            if (passed.length === 0) {
                showToast(`${action.done} ${all}`, 'success');
                return;
            }
            this.#selecting.reread();
            showToast(
                `${action.done} ${done} of ${all};`
                + ` skipped ${passed.join(', ')}`,
                'error',
            );
        })());
    }
}

function positionOf(card: HTMLElement): number {
    return parseFloat(getRequiredAttribute(card, 'data-position'));
}
