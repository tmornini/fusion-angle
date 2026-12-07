import { assertEquals } from '@std/assert';
import {
    bindVisibility,
    type PageTargets,
} from '../web-app/app/live-updates.ts';

// A page's document and window as the binding hears them,
// whose visibility the test sets, and a keeper that keeps
// what it was told. Chrome restores no page of this
// product from its back-forward cache, since every page is
// served `no-store` (it names
// `MainResourceHasCacheControlNoStore` as it declines), so
// the suite's Chrome cannot show a restore, and it is
// played here.
function boundPage(): {
    readonly told: string[];
    show(): void;
    hide(): void;
    dispatch(target: 'document' | 'window', event: Event): void;
    unbind(): void;
} {
    const told: string[] = [];
    const document = Object.assign(new EventTarget(), {
        visibilityState: 'visible' as DocumentVisibilityState,
    });
    const page: PageTargets = { document, window: new EventTarget() };
    const unbind = bindVisibility({
        open: (cause) => {
            told.push('open ' + cause);
            return Promise.resolve('open');
        },
        hide: () => {
            told.push('hide');
        },
    }, page);
    return {
        told,
        show: () => {
            document.visibilityState = 'visible';
        },
        hide: () => {
            document.visibilityState = 'hidden';
        },
        dispatch: (target, event) => {
            page[target].dispatchEvent(event);
        },
        unbind,
    };
}

function pageShow(persisted: boolean): Event {
    return Object.assign(new Event('pageshow'), { persisted });
}

// A page leaves for the back-forward cache, and comes back
// with a `pageshow` alone.
Deno.test('a restore from the back-forward cache opens the stream',
() => {
    const page = boundPage();
    try {
        page.dispatch('window', new Event('pagehide'));
        page.hide();
        page.show();
        page.dispatch('window', pageShow(true));
        assertEquals(page.told, ['hide', 'open shown']);
    } finally {
        page.unbind();
    }
});

// A restore that says it twice, in either order, opens once.
Deno.test('a restore that also turns visible opens once', () => {
    for (const visibleFirst of [true, false]) {
        const page = boundPage();
        try {
            page.dispatch('window', new Event('pagehide'));
            page.hide();
            page.dispatch('document', new Event('visibilitychange'));
            page.show();
            const said = [
                new Event('visibilitychange'), pageShow(true),
            ];
            for (const event of visibleFirst ? said : said.reverse()) {
                page.dispatch(
                    event.type === 'pageshow' ? 'window' : 'document',
                    event,
                );
            }
            assertEquals(
                page.told, ['hide', 'hide', 'open shown'],
                visibleFirst ? 'visible first' : 'pageshow first',
            );
        } finally {
            page.unbind();
        }
    }
});

// A load's `pageshow` is not `persisted`: boot opens for it.
Deno.test("a load's pageshow opens nothing", () => {
    const page = boundPage();
    try {
        page.dispatch('window', pageShow(false));
        assertEquals(page.told, []);
    } finally {
        page.unbind();
    }
});

// A page restored behind another tab stays closed until it
// is shown.
Deno.test('a restore into a hidden tab opens nothing', () => {
    const page = boundPage();
    try {
        page.dispatch('window', new Event('pagehide'));
        page.hide();
        page.dispatch('window', pageShow(true));
        assertEquals(page.told, ['hide']);
        page.show();
        page.dispatch('document', new Event('visibilitychange'));
        assertEquals(page.told, ['hide', 'open shown']);
    } finally {
        page.unbind();
    }
});
