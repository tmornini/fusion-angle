import { assertEquals, assertStrictEquals } from '@std/assert';
import './hmac-test-key.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { withLocalStorageAsync } from
    './fixtures/local-storage.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedHumanMember } from './member-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    DEFAULT_LOCK_TIMEOUT,
    nowUtc,
    type FlowWithGraph,
} from '../shared/types.ts';

const CHANNEL_NAME = 'fusion-angle:data';
const BELL_DEADLINE_MS = 5000;
const MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const FLOW_NAME = 'Stats flow';
const RENAMED = 'Stats flow, renamed in another tab';

// The stats page has no edit mode, so the only flow change it
// can ever see is another tab's: it must hear the cross-tab
// fusion-angle:data bell and re-read the server. Stubs land
// before any web-app import — the module graph reads
// session state at load.

function makeHostStub(): {
    id: string;
    innerHTML: string;
    readonly renders: number;
    nameEl: { textContent: string };
    addEventListener: () => void;
    querySelector: (selector: string) => unknown;
} {
    const nameEl = { textContent: '' };
    // renderCard requires the card slot on every render and
    // only toggles its hidden class while nothing is pinned.
    const cardEl = {
        innerHTML: '',
        classList: { add: () => {}, remove: () => {} },
    };
    // The page measures its canvas on every load. Nothing
    // lays this document out, so the canvas has no size and
    // the page neither arranges nor frames the flow for it.
    // A flow with Auto Fit off binds its pan and zoom to
    // the canvas and its zoom buttons to the gutter.
    const canvasWrapEl = {
        clientWidth: 0, clientHeight: 0,
        addEventListener: () => {},
    };
    const gutterEl = { addEventListener: () => {} };
    // Every load writes the host first, before its fetch, so
    // a wake shows here the moment it is delivered.
    let markup = '';
    let renders = 0;
    return {
        id: 'flow-stats',
        get innerHTML(): string {
            return markup;
        },
        set innerHTML(value: string) {
            markup = value;
            renders += 1;
        },
        get renders(): number {
            return renders;
        },
        nameEl,
        addEventListener: () => {},
        querySelector: (selector: string) => {
            if (selector === '.flow-stats-flow-name') {
                return nameEl;
            }
            if (selector === '#flow-stats-card') {
                return cardEl;
            }
            if (selector === '.flow-stats-canvas-wrap') {
                return canvasWrapEl;
            }
            if (selector === '.flow-stats-gutter') {
                return gutterEl;
            }
            return null;
        },
    };
}

Deno.test(
    'the flow stats page re-reads the flow on the'
    + ' cross-tab bell',
    () => withLocalStorageAsync(
        (() => {
            const storage = new Map<string, string>();
            return {
                getItem: (k: string) =>
                    storage.get(k) ?? null,
                setItem: (k: string, v: string) => {
                    storage.set(k, v);
                },
                removeItem: (k: string) => {
                    storage.delete(k);
                },
            };
        })(),
        async () => {
        const g = globalThis as Record<
            string, unknown
        >;
        const host = makeHostStub();
        g['window'] = {
            addEventListener: () => {},
        };
        g['MutationObserver'] = class {
            observe(): void {}
        };
        // The page watches its canvas for a resize; this
        // document never resizes one.
        g['ResizeObserver'] = class {
            observe(): void {}
            disconnect(): void {}
        };
        g['document'] = {
            addEventListener: () => {},
            createElement: () => ({
                className: '',
                setAttribute: () => {},
            }),
            querySelector: (sel: string) =>
                sel === '#flow-stats' ? host : null,
        };
        // A bus delivers to its listeners in the order they
        // opened. Opened before any page module opens the
        // page's bus, arrival hears each message before the
        // page does, and reads what the page had rendered.
        const arrival = new BroadcastChannel(CHANNEL_NAME);
        const rendersAtArrival: number[] = [];
        const firstArrival = new Promise<void>((resolve) => {
            arrival.onmessage = () => {
                rendersAtArrival.push(host.renders);
                resolve();
            };
        });
        let witness: BroadcastChannel | undefined;
        try {
            const { initAdapter } =
                await import(
                    './client-init.ts'
                );
            const { getClient } = await import(
                '../web-app/app/client.ts'
            );
            const db = sqliteDbAdapter();
            await seedAdminSchema(db);
            await seedHumanMember(
                db, MEMBER_ID, 'Demo Test',
            );
            const hasSchema = await initAdapter(
                () => db,
            );
            assertStrictEquals(hasSchema, true);
            getClient().putSessionToken(
                await organizationToken(),
            );
            const { inPageContext } = await import(
                './in-page-facade.ts'
            );
            const { organizationItem } = await import(
                '../client/request-context.ts'
            );
            const { postFlowCreation } = await import(
                '../client/flow-mutations.ts'
            );
            const ctx = inPageContext(
                db, await organizationToken(),
            );
            const flowId = generateIdentifier();
            await postFlowCreation(ctx, {
                flowId,
                linkId: generateIdentifier(),
                projectId: generateIdentifier(),
                name: FLOW_NAME,
            });
            // The creation rang this tab's own bell; the bus
            // never echoes it to the page, but arrival hears
            // it, and it must land before the PUT below.
            await firstArrival;
            const { init } = await import(
                '../web-app/flows/stats.ts'
            );
            await init({ flowId });
            assertStrictEquals(
                host.nameEl.textContent, FLOW_NAME,
                'precondition: the first load names'
                + ' the flow',
            );
            const rendersBeforePut = host.renders;
            const arrivalsBeforePut = rendersAtArrival.length;
            // Another tab renames the flow. The raw
            // document PUT is the wire putFlow drives —
            // the same graph back, a new name and trio —
            // minus the same-tab notify, so only the
            // BroadcastChannel below can wake this page.
            const read = await ctx.GET<FlowWithGraph>(
                organizationItem(ctx, 'flows', flowId),
            );
            const current = read.body().toValue();
            await ctx.PUT(
                organizationItem(ctx, 'flows', flowId),
                {
                    name: RENAMED,
                    is_locked: false,
                    is_auto_layout: false,
                    is_auto_fit: false,
                    lock_timeout: DEFAULT_LOCK_TIMEOUT,
                    state: 'updated',
                    state_at: nowUtc(),
                    state_event_id: generateIdentifier(),
                    graph: current.graph,
                    graphDelta: {
                        nodes: [],
                        edges: [],
                        deletions: [],
                        memberEvents: [],
                        attributeEvents: [],
                    },
                    revivals: [],
                },
                [read],
            );
            // Opened after the page's bus: once it hears the
            // bell, the page has handled every message up to
            // and including it.
            witness = new BroadcastChannel(CHANNEL_NAME);
            const bellHandled = new Promise<void>((resolve) => {
                witness!.onmessage = () => resolve();
            });
            const poster = new BroadcastChannel(
                CHANNEL_NAME,
            );
            poster.postMessage({ kind: 'full' });
            await bellHandled;
            assertEquals(
                rendersAtArrival.slice(arrivalsBeforePut),
                [rendersBeforePut],
                'the raw PUT alone must not wake'
                + ' the page',
            );
            // BroadcastChannel delivery and the re-run
            // load's fetch/render pipeline are
            // asynchronous and not fixed in length, so
            // a tick count is a guess; wait for the
            // condition instead, bounded by a deadline.
            // The assert above narrowed textContent to
            // FLOW_NAME; a closure reads it as a string.
            const shownName = (): string =>
                host.nameEl.textContent;
            const deadline = Date.now() + BELL_DEADLINE_MS;
            while (
                shownName() !== RENAMED
                && Date.now() < deadline
            ) {
                await new Promise(
                    r => setImmediate(r),
                );
            }
            poster.close();
            assertStrictEquals(
                host.nameEl.textContent, RENAMED,
                'the stats page must re-read the flow'
                + ' on the cross-tab bell',
            );
        } finally {
            arrival.close();
            witness?.close();
            // The divorce point opened ONE channel per
            // process when init subscribed; a test process
            // has no unload to reclaim it, so release it
            // here — after the assertion above.
            const { deleteNotificationChannel } =
                await import(
                    '../client/broadcast-channel.ts'
                );
            deleteNotificationChannel();
            delete g['window'];
            delete g['MutationObserver'];
            delete g['ResizeObserver'];
            delete g['document'];
        }
    }),
);
