import type { StorageBackend, Tx } from '../../api/db.ts';
import type { MemoryStorageBackend } from
    '../../api/backend-memory.ts';

// One call a backend's handle received, in call order: a
// scope's opening ('begin'), a Tx method, or a statement.
export type LoggedCall = {
    readonly scope: 'read' | 'transaction' | 'none';
    // The scope's opening order from 0; -1 for 'none'.
    readonly ordinal: number;
    readonly method: string;
    readonly args: readonly unknown[];
};

type Opened = {
    readonly inner: Tx;
    readonly scope: 'read' | 'transaction';
    readonly ordinal: number;
};

// Delegates every StorageBackend method to the memory
// backend it wraps; logs each read and transaction it
// opens, each call on the handle it hands out, and each
// statement, in call order.
export function callLogBackend(inner: MemoryStorageBackend): {
    readonly backend: StorageBackend;
    calls(): readonly LoggedCall[];
} {
    const logged: LoggedCall[] = [];
    const opened = new WeakMap<Tx, Opened>();
    let ordinals = 0;
    const open = (
        scope: 'read' | 'transaction',
        args: readonly unknown[],
        tx: Tx,
    ): Tx => {
        const ordinal = ordinals++;
        logged.push({
            scope, ordinal, method: 'begin', args: [...args],
        });
        const logging = new Proxy(tx, {
            get(target, key) {
                const value: unknown = Reflect.get(
                    target, key, target,
                );
                if (typeof value !== 'function') return value;
                return (...callArgs: unknown[]): unknown => {
                    logged.push({
                        scope,
                        ordinal,
                        method: String(key),
                        args: [...callArgs],
                    });
                    return Reflect.apply(value, target, callArgs);
                };
            },
        });
        opened.set(logging, { inner: tx, scope, ordinal });
        return logging;
    };
    const openedOf = (tx: Tx): Opened => {
        const found = opened.get(tx);
        if (found === undefined) {
            throw new Error(
                'a statement on a handle this backend'
                + ' did not open',
            );
        }
        return found;
    };
    const backend: StorageBackend = {
        read: (fn) => inner.read(
            (tx) => fn(open('read', [], tx)),
        ),
        transaction: (mode, fn) => inner.transaction(
            mode, (tx) => fn(open('transaction', [mode], tx)),
        ),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: (attempt, rows, now, tx) => {
            const args = [
                rows.map(({ method, path, name }) =>
                    [method, path, name]),
            ];
            if (tx === undefined) {
                logged.push({
                    scope: 'none',
                    ordinal: -1,
                    method: 'executeLedger',
                    args,
                });
                return inner.executeLedger(
                    attempt, rows, now, undefined,
                );
            }
            const { inner: innerTx, scope, ordinal } = openedOf(tx);
            logged.push({
                scope,
                ordinal,
                method: 'executeLedger',
                args,
            });
            return inner.executeLedger(attempt, rows, now, innerTx);
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return {
        backend,
        calls: () => [...logged],
    };
}
