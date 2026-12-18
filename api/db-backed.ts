import {
    backendRunner,
    ambientRunner,
} from './db.ts';
import type {
    Bell,
    DbAdapter,
    StorageBackend,
    Tx,
    TxRunner,
} from './db.ts';
import {
    NotificationHub,
    type NotificationLimits,
} from './notification-hub.ts';
import type {
    Attempt,
    StatementAnswer,
    StatementBind,
} from '../shared/ledger-statement.ts';
import type { LatencySimulation } from './latency.ts';
import { budgetedBackends } from './write-budget.ts';
import type { ComponentState } from
    '../shared/system-status.ts';
import { HistoryEntityStore }
    from './store-history-entity.ts';
import {
    validateMessagePairEntity,
} from './validators.ts';

// One adapter over any StorageBackend. The per-backend
// variation rides in the constructor: the backend and a
// latency shim — both presets pass a no-op shim today.
// Schema lifecycle delegates to the backend.
//
// The surviving store rides HistoryEntityStore (message
// plane only — clients table eliminated).
export class BackedDbAdapter
    implements DbAdapter, LatencySimulation
{
    readonly #backend: StorageBackend;
    readonly #latency: () => Promise<void>;

    // Declared concrete, not as the `EntityStore` face: a
    // test holding the adapter keeps `getAll()` as its
    // whole-plane oracle, while nothing typed `DbAdapter` —
    // every derive, route handler, and transaction view —
    // can reach it.
    readonly messagePairs!: HistoryEntityStore;

    constructor(
        backend: StorageBackend,
        latency: () => Promise<void>,
    ) {
        this.#backend = backend;
        this.#latency = latency;
        Object.assign(
            this,
            this.#buildStores(backendRunner(backend)),
        );
    }

    simulateLatency(): Promise<void> {
        return this.#latency();
    }

    hasSchema(): Promise<boolean> {
        return this.#backend.hasSchema();
    }

    postSchemaCreation(): Promise<void> {
        return this.#backend.postSchemaCreation();
    }

    ensureTable(): Promise<void> {
        return this.#backend.ensureTable();
    }

    executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        now?: string,
        tx?: Tx,
    ): Promise<StatementAnswer[]> {
        return this.#backend.executeLedger(
            attempt, rows, now, tx,
        );
    }

    deleteSchema(): Promise<void> {
        return this.#backend.deleteSchema();
    }

    probe(): Promise<ComponentState> {
        return this.#backend.probe();
    }

    get backend(): StorageBackend {
        return this.#backend;
    }

    // The open client. A route that must re-read and
    // write as one transaction uses this; token rotation
    // and revocation read a refusal from the answer.
    clientOn(tx: Tx): DbAdapter {
        return this.#viewForTx(tx);
    }

    async readTransaction<R>(
        fn: (view: DbAdapter) => Promise<R>,
    ): Promise<R> {
        return this.#backend.transaction(
            'readonly',
            (tx) => fn(this.#viewForTx(tx)),
        );
    }

    #viewForTx(tx: Tx): DbAdapter {
        // Nested readTransaction re-enters the open client.
        // The outer mode is already fixed, so a read inside
        // a seed phase sees that phase's uncommitted rows.
        const stores = this.#buildStores(
            ambientRunner(tx),
        );
        const view: DbAdapter = {
            ...stores,
            deleteSchema: () => this.deleteSchema(),
            hasSchema: () => this.hasSchema(),
            postSchemaCreation: () =>
                this.postSchemaCreation(),
            ensureTable: () => this.ensureTable(),
            executeLedger: (attempt, rows, now) =>
                this.executeLedger(attempt, rows, now, tx),
            probe: () => this.probe(),
            readTransaction: (fn) => fn(view),
        };
        return view;
    }

    // Returns the concrete store so the class field keeps
    // `getAll`; `DbStores` stays the view's type, and a
    // view never sees the whole-plane read.
    #buildStores(run: TxRunner): {
        messagePairs: HistoryEntityStore;
    } {
        return {
            messagePairs: new HistoryEntityStore(
                'fa_message_pairs',
                run,
                validateMessagePairEntity,
            ),
        };
    }
}

// A write that reads and lands in one transaction opens the
// client beneath the adapter. A view has no backend of its
// own; callers pass the backed adapter the route already
// holds.
export function backedWrite(
    adapter: DbAdapter,
): {
    readonly backend: StorageBackend;
    readonly clientOn: (tx: Tx) => DbAdapter;
} {
    if (
        !('backend' in adapter)
        || !('clientOn' in adapter)
    ) {
        throw new Error(
            'a transactional write requires a backed'
                + ' adapter',
        );
    }
    return adapter as DbAdapter & {
        backend: StorageBackend;
        clientOn: (tx: Tx) => DbAdapter;
    };
}

// The adapter a process serves streams from: one hub, its
// own, for its life. A transaction's view is built apart
// and never carries it. `writingAt` makes a new adapter for
// one request, sharing this one's hub, whose writes count
// against the write budgets of the UTC day the request's own
// stamp names (api/write-budget.ts).
export type ServedDbAdapter = BackedDbAdapter & {
    readonly notifications: NotificationHub;
    readonly writingAt: (requestAt: string) => ServedDbAdapter;
};

// The hub subscribes to the bell on its first open, so
// building one opens nothing.
export function servedDbAdapter(
    backend: StorageBackend,
    latency: () => Promise<void>,
    limits: NotificationLimits,
    bell: Bell,
): ServedDbAdapter {
    const notifications = new NotificationHub(limits, bell);
    const budgetedAt = budgetedBackends(backend);
    const servedOver = (over: StorageBackend): ServedDbAdapter =>
        Object.assign(new BackedDbAdapter(over, latency), {
            notifications,
            writingAt: (requestAt: string) =>
                servedOver(budgetedAt(requestAt)),
        });
    return servedOver(backend);
}

// The adapter one request reads and writes through. Over a
// served adapter it counts what the request writes against
// the write budgets; over the plain adapter a test hands the
// API it is that adapter, and counts nothing. The seed and
// the wipe never pass through it.
export function requestAdapterOf(
    adapter: DbAdapter,
    requestAt: string,
): DbAdapter {
    return 'writingAt' in adapter
        ? (adapter as ServedDbAdapter).writingAt(requestAt)
        : adapter;
}

// A stream opens on the hub beneath the adapter the route
// holds; an unserved adapter and a view have none.
export function notificationHubOf(
    adapter: DbAdapter,
): NotificationHub {
    if (
        !('notifications' in adapter)
        || !(adapter.notifications instanceof NotificationHub)
    ) {
        throw new Error(
            'a notification stream requires a served adapter',
        );
    }
    return adapter.notifications;
}
