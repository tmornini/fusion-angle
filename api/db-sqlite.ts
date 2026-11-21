import { BackedDbAdapter } from './db-backed.ts';
import { SqliteBackend } from './backend-sqlite.ts';

// In-process SQLite adapter for the suite. No URL
// and no options: the backend owns its temp file.
// A construction preset over BackedDbAdapter — a
// factory, not a subclass. Latency and notify
// are no-ops.
//
// The return type is the class, not
// `GuardedDbAdapter & LatencySimulation`: the class
// declares `messagePairs` concrete, so a test holding one
// keeps `getAll()` as its whole-plane oracle. Every face
// the product passes around still hides it.
export function sqliteDbAdapter(): BackedDbAdapter {
    return sqliteDbAdapterOver(new SqliteBackend());
}

// The same preset over a backend the caller holds, such as
// a copy of another's rows.
export function sqliteDbAdapterOver(
    backend: SqliteBackend,
): BackedDbAdapter {
    return new BackedDbAdapter(
        backend,
        async () => {},
        () => {},
    );
}

export type SqliteDbAdapter =
    ReturnType<typeof sqliteDbAdapter>;
