import { assertRejects, assertStrictEquals } from '@std/assert';
import { RingReader } from '../web-app/app/ring-reader.ts';

// A panel whose reads the test lands one at a time.
function panel() {
    const landings: (() => void)[] = [];
    const closes = new EventTarget();
    const page = { form: false, dialog: false, reads: 0 };
    const read = (): Promise<void> => {
        page.reads += 1;
        return new Promise((resolve) => landings.push(resolve));
    };
    const rings = new RingReader({
        holdsRead: () => page.form,
        holdsPaint: () => page.dialog,
        reread: read,
        closes,
    }, new AbortController().signal);
    return {
        page, rings, closes, read,
        // Lands the read at `index`, and lets what waits on
        // it run.
        land: async (index: number): Promise<void> => {
            landings[index]!();
            await new Promise((resolve) => setTimeout(resolve, 0));
        },
    };
}

Deno.test('a ring reads at once when nothing is held', async () => {
    const { page, rings, land } = panel();
    rings.ring();
    assertStrictEquals(page.reads, 1);
    await land(0);
    assertStrictEquals(page.reads, 1);
});

Deno.test('rings while a form is open read once, on release',
async () => {
    const { page, rings, land } = panel();
    page.form = true;
    rings.ring();
    rings.ring();
    rings.release();
    assertStrictEquals(page.reads, 0);
    page.form = false;
    rings.release();
    assertStrictEquals(page.reads, 1);
    await land(0);
    rings.release();
    assertStrictEquals(page.reads, 1);
});

Deno.test('a release with nothing owed reads nothing', () => {
    const { page, rings } = panel();
    rings.release();
    assertStrictEquals(page.reads, 0);
});

Deno.test('a ring during a read reads once more after it',
async () => {
    const { page, rings, land } = panel();
    rings.ring();
    rings.ring();
    assertStrictEquals(page.reads, 1);
    await land(0);
    assertStrictEquals(page.reads, 2);
    await land(1);
    assertStrictEquals(page.reads, 2);
});

Deno.test('a ring during the panel\'s own load is heard after it',
async () => {
    const { page, rings, read, land } = panel();
    void rings.reading(read);
    rings.ring();
    assertStrictEquals(page.reads, 1);
    await land(0);
    assertStrictEquals(page.reads, 2);
    await land(1);
});

Deno.test('a read sent beside another leaves the ring owed',
async () => {
    const { page, rings, read, land } = panel();
    void rings.reading(read);
    rings.ring();
    void rings.reading(read);
    // The later read lands first; the earlier, older one
    // lands last.
    await land(1);
    assertStrictEquals(page.reads, 2);
    await land(0);
    assertStrictEquals(page.reads, 3);
    await land(2);
});

Deno.test('an answer an open form refuses is owed again',
async () => {
    const { page, rings, land } = panel();
    rings.ring();
    page.form = true;
    assertStrictEquals(rings.mayTake(), false);
    await land(0);
    assertStrictEquals(page.reads, 1);
    page.form = false;
    assertStrictEquals(rings.mayTake(), true);
    rings.release();
    assertStrictEquals(page.reads, 2);
    await land(1);
});

Deno.test('a reread a later read overtook is dropped and owed',
async () => {
    const { page, rings, read, land } = panel();
    rings.ring();
    void rings.reading(read);
    await land(1);
    assertStrictEquals(rings.mayTake(), false);
    await land(0);
    assertStrictEquals(page.reads, 3);
    assertStrictEquals(rings.mayTake(), true);
    await land(2);
    assertStrictEquals(page.reads, 3);
});

Deno.test('a form\'s closing dialog releases', async () => {
    const { page, rings, closes, land } = panel();
    page.form = true;
    rings.ring();
    page.form = false;
    closes.dispatchEvent(new Event('close'));
    assertStrictEquals(page.reads, 1);
    await land(0);
});

Deno.test('an open dialog holds the paint and not the read',
async () => {
    const { page, rings, closes, land } = panel();
    const painted: string[] = [];
    page.dialog = true;
    rings.ring();
    assertStrictEquals(page.reads, 1);
    assertStrictEquals(rings.mayTake(), true);
    rings.paint(() => painted.push('first'));
    await land(0);
    rings.paint(() => painted.push('second'));
    assertStrictEquals(painted.join(), '');
    page.dialog = false;
    closes.dispatchEvent(new Event('close'));
    assertStrictEquals(painted.join(), 'second');
    rings.release();
    assertStrictEquals(painted.join(), 'second');
    // The paint was owed, not a read.
    assertStrictEquals(page.reads, 1);
});

Deno.test('a paint with nothing held drops one still waiting',
() => {
    const { page, rings } = panel();
    const painted: string[] = [];
    page.dialog = true;
    rings.paint(() => painted.push('held'));
    page.dialog = false;
    rings.paint(() => painted.push('fresh'));
    rings.release();
    assertStrictEquals(painted.join(), 'fresh');
});

// A save lets go of what held the paint, and its own write
// rings: the paint that waited was read before the save.
Deno.test('a ring that reads at once drops the paint that waited',
async () => {
    const { page, rings, land } = panel();
    const painted: string[] = [];
    page.dialog = true;
    rings.paint(() => painted.push('before the save'));
    page.dialog = false;
    rings.ring();
    assertStrictEquals(page.reads, 1);
    assertStrictEquals(painted.join(), '');
    rings.paint(() => painted.push('after it'));
    await land(0);
    assertStrictEquals(painted.join(), 'after it');
});

Deno.test('a ring during a read leaves the paint that waited',
async () => {
    const { page, rings, read, land } = panel();
    const painted: string[] = [];
    void rings.reading(read);
    page.dialog = true;
    rings.paint(() => painted.push('held'));
    rings.ring();
    page.dialog = false;
    rings.release();
    assertStrictEquals(painted.join(), 'held');
    await land(0);
    await land(1);
});

Deno.test('a read that fails still lets a later ring read',
async () => {
    const { page, rings } = panel();
    const failed = rings.reading(
        () => Promise.reject(new Error('no answer')),
    );
    rings.ring();
    assertStrictEquals(page.reads, 0);
    await assertRejects(() => failed, Error, 'no answer');
    assertStrictEquals(page.reads, 1);
});
