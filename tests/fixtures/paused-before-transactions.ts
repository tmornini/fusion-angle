import type { BackedDbAdapter } from '../../api/db-backed.ts';
import type { DbAdapter, Tx, TxMode } from '../../api/db.ts';

// `db`, except that each transaction it opens first runs the
// next of `betweens`, while one is left: each runs between a
// write's reads and its transaction.
export function pausedBeforeTransactions(
    db: BackedDbAdapter,
    betweens: readonly (() => Promise<void>)[],
): DbAdapter {
    const left = [...betweens];
    const backend = new Proxy(db.backend, {
        get(target, key) {
            if (key === 'transaction') {
                return async <R>(
                    mode: TxMode,
                    fn: (tx: Tx) => Promise<R>,
                ): Promise<R> => {
                    const between = left.shift();
                    if (between !== undefined) await between();
                    return target.transaction(mode, fn);
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
    return new Proxy(db, {
        get(target, key) {
            if (key === 'backend') return backend;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}
