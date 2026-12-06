import {
    BackedDbAdapter,
    type ServedDbAdapter,
    servedDbAdapter,
} from './db-backed.ts';
import { MemoryStorageBackend }
    from './backend-memory.ts';
import type { NotificationLimits } from
    './notification-hub.ts';

// In-memory adapter for tests and the automated suite: a
// synchronous backend and no latency. A construction
// preset over BackedDbAdapter — a factory, not a subclass.
//
// The return type is the class, not
// `DbAdapter & LatencySimulation`: the class
// declares `messagePairs` concrete, so a test holding one
// keeps `getAll()` as its whole-plane oracle. Every face
// the product passes around still hides it.
export function memoryDbAdapter(): BackedDbAdapter {
    return memoryDbAdapterOver(new MemoryStorageBackend());
}

// The same preset over a backend the caller holds, such as
// a copy of another's rows.
export function memoryDbAdapterOver(
    backend: MemoryStorageBackend,
): BackedDbAdapter {
    return new BackedDbAdapter(
        backend,
        async () => {},
    );
}

// The same preset, served: the backend is its own bell, so
// a write to it rings the adapter's streams.
export function servedMemoryDbAdapterOver(
    backend: MemoryStorageBackend,
    limits: NotificationLimits,
): ServedDbAdapter {
    return servedDbAdapter(
        backend,
        async () => {},
        limits,
        backend,
    );
}

// Call-site type for the factory return. Kept under the
// former class name so type annotations stay stable while
// construction moves to composition.
export type MemoryDbAdapter =
    ReturnType<typeof memoryDbAdapter>;
