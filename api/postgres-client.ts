// Thin postgres.js wrapper. Application code never imports
// postgres. begin is one transaction; advisory locks are
// pg_advisory_xact_lock inside it.

import postgres from 'postgres';
import { FA_EVENTS_CHANNEL, POOL_MAX } from './advisory-lock.ts';
import {
    BellUnavailable,
    errorClassOf,
    lostEach,
    ringEach,
    type Bell,
    type BellHearer,
} from './db.ts';
import { errorCodeOf } from './errors-postgres.ts';
import { MS_PER_SECOND } from '../shared/types.ts';

// postgres.js's per-statement switch for `unsafe`. With
// prepare, the text is a named statement cached per
// connection, as a tagged query's is; without, every call
// parses and plans afresh.
export interface UnsafeOptions {
    readonly prepare: boolean;
}

export interface SqlClient {
    query<T>(
        strings: TemplateStringsArray,
        ...values: readonly unknown[]
    ): Promise<T[]>;
    begin<T>(
        fn: (sql: SqlClient) => Promise<T>,
        options?: string,
    ): Promise<T>;
    unsafe<T>(
        query: string,
        parameters?: readonly unknown[],
        options?: UnsafeOptions,
    ): Promise<T[]>;
    end(): Promise<void>;
}

type BeginFn = (
    fn: (tx: Tagged) => Promise<unknown>,
) => Promise<unknown>;

type Tagged = {
    (
        strings: TemplateStringsArray,
        ...values: readonly unknown[]
    ): Promise<unknown[]>;
    begin: BeginFn & (
        (
            options: string,
            fn: (tx: Tagged) => Promise<unknown>,
        ) => Promise<unknown>
    );
    savepoint?: BeginFn;
    unsafe: (
        query: string,
        parameters?: readonly unknown[],
        options?: UnsafeOptions,
    ) => Promise<unknown[]>;
    end?: () => Promise<void>;
};

function wrap(sql: Tagged): SqlClient {
    return {
        query<T>(
            strings: TemplateStringsArray,
            ...values: readonly unknown[]
        ): Promise<T[]> {
            return sql(strings, ...values) as
                unknown as Promise<T[]>;
        },
        begin<T>(
            fn: (inner: SqlClient) => Promise<T>,
            options?: string,
        ): Promise<T> {
            const inner = (tx: Tagged): Promise<T> =>
                fn(wrap(tx));
            if (sql.savepoint !== undefined) {
                return sql.savepoint(inner) as Promise<T>;
            }
            if (options !== undefined) {
                return sql.begin(options, inner) as
                    Promise<T>;
            }
            return sql.begin(inner) as Promise<T>;
        },
        unsafe<T>(
            query: string,
            parameters?: readonly unknown[],
            options?: UnsafeOptions,
        ): Promise<T[]> {
            return sql.unsafe(query, parameters, options) as
                unknown as Promise<T[]>;
        },
        end(): Promise<void> {
            return sql.end?.() ?? Promise.resolve();
        },
    };
}

export interface PostgresConnectOptions {
    readonly statementTimeoutMs?: number;
    readonly acquireTimeoutMs?: number;
    readonly debug?: (
        connection: number,
        query: string,
        parameters: unknown[],
    ) => void;
}

export function connectPostgres(
    url: string,
    options?: PostgresConnectOptions,
): SqlClient {
    const acquireMs = options?.acquireTimeoutMs;
    const statementMs = options?.statementTimeoutMs;
    const debug = options?.debug;
    return wrap(postgres(url, {
        max: POOL_MAX,
        // The api login reads no catalog. 4.1.1 loads
        // types lazily and survives a refused load
        // (measured); false says so, and never tries one.
        fetch_types: false,
        onnotice: () => {},
        ...(debug !== undefined
            ? { debug }
            : {}),
        ...(acquireMs !== undefined
            ? {
                connect_timeout: Math.max(
                    1,
                    Math.ceil(acquireMs / 1000),
                ),
            }
            : {}),
        ...(statementMs !== undefined
            ? {
                connection: {
                    statement_timeout: statementMs,
                },
            }
            : {}),
    }) as unknown as Tagged);
}

// The LISTEN connection, on a face apart from SqlClient,
// which is also a transaction's type: it runs no query.
export interface ListenConnection {
    end(): Promise<void>;
}

// What a LISTEN connection tells its holder: each payload
// notified on the events channel, and every close, the one
// its own `end` asks for included.
export interface ListenEvents {
    notify(payload: string): void;
    close(): void;
}

// One attempt: resolves once the connection is listening,
// and rejects, holding nothing, when it cannot.
export type ListenConnector =
    (events: ListenEvents) => Promise<ListenConnection>;

// A client of its own: one connection that never idles out
// or retires, and loads no types. It issues LISTEN itself;
// the driver's `listen` re-listens without end and says
// nothing when its connection is down.
export function listenConnectorFor(
    url: string,
    bounds: {
        readonly statementTimeoutMs: number;
        readonly acquireTimeoutMs: number;
    },
): ListenConnector {
    return async (events) => {
        const options = {
            max: 1,
            idle_timeout: null,
            max_lifetime: null,
            fetch_types: false,
            // The driver sets this on its own listener's
            // client, which never subscribes; its types do
            // not name it.
            no_subscribe: true,
            onnotice: () => {},
            connect_timeout: Math.max(
                1,
                Math.ceil(bounds.acquireTimeoutMs / MS_PER_SECOND),
            ),
            connection: {
                statement_timeout: bounds.statementTimeoutMs,
            },
            onnotify: (channel: string, payload: string) => {
                if (channel === FA_EVENTS_CHANNEL) {
                    events.notify(payload);
                }
            },
            onclose: () => {
                events.close();
            },
        };
        const sql = wrap(
            postgres(url, options) as unknown as Tagged,
        );
        try {
            await sql.unsafe('LISTEN ' + FA_EVENTS_CHANNEL);
        } catch (error) {
            await sql.end();
            throw error;
        }
        return { end: () => sql.end() };
    };
}

// idle: no connection. attempting: one attempt, which every
// subscribe waits on. listening: the connection is held.
// ending: the bell is done, and connects no more; `ended`
// settles once what it held has ended.
type BellState =
    | { readonly kind: 'idle' | 'attempting' }
    | {
        readonly kind: 'listening';
        readonly connection: ListenConnection;
    }
    | { readonly kind: 'ending'; readonly ended: Promise<void> };

// An ending, or `timeoutMs`, whichever comes first. One
// that fails after the bound has passed has nobody left to
// tell, so the log says it, by class and code, as the
// bell's other faults are said.
function endedWithin(
    ending: Promise<void>,
    timeoutMs: number,
): Promise<void> {
    return new Promise((resolve, reject) => {
        let late = false;
        const bound = setTimeout(() => {
            late = true;
            console.error('notification bell end timed out', {
                timeoutMs,
            });
            resolve();
        }, timeoutMs);
        ending.then(
            () => {
                clearTimeout(bound);
                resolve();
            },
            (error: unknown) => {
                clearTimeout(bound);
                if (!late) {
                    reject(error);
                    return;
                }
                console.error('notification bell end failed', {
                    code: errorCodeOf(error),
                    error: errorClassOf(error),
                });
            },
        );
    });
}

// Postgres's bell: one LISTEN connection for the process,
// made when a subscribe finds none. It keeps no timer and
// no count and never retries on its own: the next
// subscribe is the next attempt.
export class PostgresBell implements Bell {
    readonly #connect: ListenConnector;
    readonly #hearers = new Set<BellHearer>();
    #state: BellState = { kind: 'idle' };
    // The attempt in flight, or one already over. A waiter
    // awaits it, then reads what it came to from the state
    // it left.
    #attempt: Promise<void> = Promise.resolve();

    constructor(connect: ListenConnector) {
        this.#connect = connect;
    }

    async subscribeBell(
        hearer: BellHearer,
    ): Promise<() => void> {
        if (this.#state.kind === 'idle') {
            this.#state = { kind: 'attempting' };
            this.#attempt = this.#listen();
        }
        await this.#attempt;
        if (this.#state.kind !== 'listening') {
            throw new BellUnavailable();
        }
        this.#hearers.add(hearer);
        return () => {
            this.#hearers.delete(hearer);
        };
    }

    // Ends the bell for good, once: every later caller is
    // handed the first call's ending, and its bound is the
    // first call's. The bell is `ending` before the
    // connection is asked to end, so the close that follows
    // is no loss and no hearer is told. An attempt in
    // flight ends what it opens. A database that stalls
    // the attempt, or the end, can hold it past the
    // connect and statement timeouts, which bound only what
    // the server answers: the ending settles at
    // `timeoutMs`, said in the log, and what it waited on
    // still ends what it opened when it lands.
    end(timeoutMs: number): Promise<void> {
        const from = this.#state;
        if (from.kind === 'ending') {
            return from.ended;
        }
        const ended = endedWithin(
            this.#attempt.then(async () => {
                if (from.kind === 'listening') {
                    await from.connection.end();
                }
            }),
            timeoutMs,
        );
        this.#state = { kind: 'ending', ended };
        return ended;
    }

    // One attempt. It leaves the bell listening, or idle
    // once refused; a bell that began ending meanwhile
    // stays ending. The log names the fault's code and its
    // class, as `ringEach` names one, so a fault with no
    // code is still named; never its message, which can
    // carry the login's URL.
    async #listen(): Promise<void> {
        let connection: ListenConnection;
        try {
            connection = await this.#connect({
                notify: (payload) => {
                    ringEach(this.#hearers, payload);
                },
                close: () => {
                    this.#closed();
                },
            });
        } catch (error) {
            console.error('notification bell refused', {
                code: errorCodeOf(error),
                error: errorClassOf(error),
            });
            if (this.#state.kind === 'attempting') {
                this.#state = { kind: 'idle' };
            }
            return;
        }
        if (this.#state.kind === 'ending') {
            await connection.end();
            return;
        }
        this.#state = { kind: 'listening', connection };
    }

    // Only a close while listening is a loss. The bell is
    // idle before any hearer is told, so a subscribe made
    // from `lost` attempts anew, and before the lost
    // connection's client is ended, so the close that end
    // reports is no second loss. The end is not awaited:
    // a loss waits on nothing, and what fails it is
    // logged as the attempt's refusal is.
    #closed(): void {
        const from = this.#state;
        if (from.kind !== 'listening') {
            return;
        }
        console.error('notification bell closed', {});
        const hearers = [...this.#hearers];
        this.#hearers.clear();
        this.#state = { kind: 'idle' };
        void from.connection.end().catch((error: unknown) => {
            console.error('notification bell end failed', {
                code: errorCodeOf(error),
                error: errorClassOf(error),
            });
        });
        lostEach(hearers);
    }
}
