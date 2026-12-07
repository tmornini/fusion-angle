import { assertStrictEquals } from '@std/assert';
import './hmac-test-key.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { withLocalStorageAsync } from
    './fixtures/local-storage.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedHumanMember } from './member-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { DEFAULT_LOCK_TIMEOUT } from '../shared/types.ts';

const BELL_DEADLINE_MS = 5000;
const MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const FLOW_NAME = 'Stats flow';
const RENAMED = 'Stats flow, renamed';

// The stats page has no edit mode, so the only flow change it
// can ever see is a write elsewhere: it must hear the flow
// bell and re-read the server. Stubs land before any web-app
// import — the module graph reads session state at load.

function makeHostStub(): {
    id: string;
    innerHTML: string;
    nameEl: { textContent: string };
    addEventListener: () => void;
    contains: () => boolean;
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
    return {
        id: 'flow-stats',
        innerHTML: '',
        nameEl,
        addEventListener: () => {},
        // Focus is nowhere in this document, so the page's
        // repaint has none to keep.
        contains: () => false,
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
    + ' flow bell',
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
        g['HTMLElement'] = class {};
        g['document'] = {
            activeElement: null,
            addEventListener: () => {},
            createElement: () => ({
                className: '',
                setAttribute: () => {},
            }),
            querySelector: (sel: string) =>
                sel === '#flow-stats' ? host : null,
        };
        try {
            const { initAdapter } =
                await import(
                    './client-init.ts'
                );
            const { getClient } = await import(
                '../web-app/app/client.ts'
            );
            const db = memoryDbAdapter();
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
            const { getFlowGraph } = await import(
                '../client/flow-queries.ts'
            );
            const { postFlowCreation, putFlow } = await import(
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
            const { init } = await import(
                '../web-app/flows/stats.ts'
            );
            await init({ flowId });
            assertStrictEquals(
                host.nameEl.textContent, FLOW_NAME,
                'precondition: the first load names'
                + ' the flow',
            );
            // A write in this tab renames the flow: the
            // same graph back under a new name. Its bell is
            // all that can wake this page.
            const { nodes, edges } =
                await getFlowGraph(ctx, flowId);
            await putFlow(ctx, flowId, {
                name: RENAMED,
                isLocked: false,
                isAutoLayout: false,
                isAutoFit: false,
                lockTimeout: DEFAULT_LOCK_TIMEOUT,
                nodes,
                edges,
            });
            // The re-run load's fetch/render pipeline is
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
            assertStrictEquals(
                host.nameEl.textContent, RENAMED,
                'the stats page must re-read the flow'
                + ' on the flow bell',
            );
        } finally {
            delete g['window'];
            delete g['MutationObserver'];
            delete g['ResizeObserver'];
            delete g['HTMLElement'];
            delete g['document'];
        }
    }),
);
