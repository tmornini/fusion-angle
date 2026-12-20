import { backedWrite } from '../../api/db-backed.ts';
import type { DbAdapter, Tx } from '../../api/db.ts';

// The adapter as the door sees it, except that the first
// statement a transaction's view runs first runs `inside` on
// that view: under the hold, after its read again and before
// its statement. The memory backend serializes whole
// transactions, so a write that lands there lands in the
// hold's own.
export function insideHold(
    db: DbAdapter,
    inside: (view: DbAdapter) => Promise<void>,
): DbAdapter {
    let armed = true;
    return new Proxy(db, {
        get(target, key) {
            if (key === 'clientOn') {
                return (tx: Tx): DbAdapter => {
                    const view = backedWrite(target).clientOn(tx);
                    return {
                        ...view,
                        executeLedger: async (
                            ...statement: Parameters<
                                DbAdapter['executeLedger']
                            >
                        ) => {
                            if (armed) {
                                armed = false;
                                await inside(view);
                            }
                            return view.executeLedger(...statement);
                        },
                    };
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}
