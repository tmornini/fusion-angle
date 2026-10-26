import { BackedDbAdapter } from './db-backed.ts';
import { SqliteBackend } from './backend-sqlite.ts';

// In-process SQLite adapter for the suite. No URL
// and no options: the backend owns its temp file.
// A construction preset over BackedDbAdapter — a
// factory, not a subclass. Latency, open, and
// notify are no-ops.
//
// The return type is the class, not
// `GuardedDbAdapter & LatencySimulation`: the class
// declares `messagePairs` concrete, so a test holding one
// keeps `getAll()` as its whole-plane oracle. Every face
// the product passes around still hides it.
export function sqliteDbAdapter(): BackedDbAdapter {
    return new BackedDbAdapter(
        new SqliteBackend(),
        async () => {},
        async () => {},
        () => {},
    );
}

export type SqliteDbAdapter =
    ReturnType<typeof sqliteDbAdapter>;
