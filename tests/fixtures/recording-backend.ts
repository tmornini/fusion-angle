import type { StorageBackend } from '../../api/db.ts';
import type { MemoryStorageBackend } from
    '../../api/backend-memory.ts';
import type {
    StatementAnswer,
    StatementBind,
} from '../../shared/ledger-statement.ts';

// One answered ledger statement: the rows it bound and what
// the backend answered for each, index for index.
export type RecordedStatement = {
    readonly binds: readonly StatementBind[];
    readonly answers: readonly StatementAnswer[];
};

// Delegates every StorageBackend method to the memory
// backend it wraps; keeps each executeLedger call's binds
// and answers, in call order.
export function recordingBackend(
    inner: MemoryStorageBackend,
): {
    readonly backend: StorageBackend;
    statements(): readonly RecordedStatement[];
} {
    const recorded: RecordedStatement[] = [];
    const backend: StorageBackend = {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(mode, fn),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: async (attempt, rows, now, tx) => {
            const answers = await inner.executeLedger(
                attempt, rows, now, tx,
            );
            recorded.push({
                binds: [...rows],
                answers: [...answers],
            });
            return answers;
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return {
        backend,
        statements: () => [...recorded],
    };
}

// The payloads of the rows that inserted, de-duplicated,
// in order: what a statement rang.
export function rungOf(
    statements: readonly RecordedStatement[],
): readonly string[] {
    const rung = new Set<string>();
    for (const statement of statements) {
        statement.answers.forEach((answer, i) => {
            if (!answer.inserted) return;
            rung.add(statement.binds[i]!.notify);
        });
    }
    return [...rung];
}
