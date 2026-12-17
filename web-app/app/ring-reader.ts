// When a live change reaches a panel the person is working
// in. A form open over the held read holds the next read: the
// save must name the head the form was filled from, or it
// would replace a newer one unseen. A dialog open in the
// panel, or a control moved and not saved, holds the paint
// alone: the panel takes the fresh read, so a confirm names
// the newest head, and shows it when the person lets go.
export class RingReader {
    readonly #holdsRead: () => boolean;
    readonly #holdsPaint: () => boolean;
    readonly #reread: () => Promise<void>;
    // A change no read has answered yet.
    #owed = false;
    #inFlight = 0;
    // Another read was sent while one was in flight: either
    // may be the older.
    #overtaken = false;
    // The paint the person is holding up, the newest alone.
    #waiting: (() => void) | null = null;

    // closes hears the dialogs' close events: the document,
    // which a close event reaches only in its capture phase,
    // since it does not bubble.
    constructor(
        panel: {
            readonly holdsRead: () => boolean;
            readonly holdsPaint: () => boolean;
            readonly reread: () => Promise<void>;
            readonly closes: EventTarget;
        },
        signal: AbortSignal,
    ) {
        this.#holdsRead = panel.holdsRead;
        this.#holdsPaint = panel.holdsPaint;
        this.#reread = panel.reread;
        panel.closes.addEventListener(
            'close', () => this.release(), { capture: true, signal },
        );
    }

    // Something the panel shows changed. Rings heard while a
    // read is held or in flight are one read. A read that
    // goes out at once paints what is newer than the paint
    // still waiting, which goes.
    ring(): void {
        this.#owed = true;
        if (this.#inFlight === 0 && !this.#holdsRead()) {
            this.#waiting = null;
        }
        this.release();
    }

    // The person let go of something: a form or a dialog
    // closed, a slider went back, a drag ended.
    release(): void {
        if (this.#waiting !== null) this.paint(this.#waiting);
        if (!this.#owed || this.#inFlight > 0) return;
        if (this.#holdsRead()) return;
        void this.reading(this.#reread);
    }

    // Runs a read of the panel's own: an open, a save's
    // reload, or a reread. It pays what is owed, unless
    // another read is in flight, whose older answer could
    // land last.
    async reading<T>(read: () => Promise<T>): Promise<T> {
        this.#overtaken = this.#inFlight > 0;
        if (!this.#overtaken) this.#owed = false;
        this.#inFlight += 1;
        try {
            return await read();
        } finally {
            this.#inFlight -= 1;
            this.release();
        }
    }

    // Whether the panel may take a reread's answer. A form
    // may have opened since it was sent, or a save's reload
    // been sent after it: the answer is dropped then, and the
    // read is owed again.
    mayTake(): boolean {
        if (!this.#holdsRead() && !this.#overtaken) return true;
        this.#owed = true;
        return false;
    }

    // Paints now, or when the person lets go.
    paint(repaint: () => void): void {
        this.#waiting = null;
        if (this.#holdsPaint()) {
            this.#waiting = repaint;
            return;
        }
        repaint();
    }
}
