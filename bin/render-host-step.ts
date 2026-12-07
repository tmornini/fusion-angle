// The Render host step: what the host's first login,
// fusion_angle, does once, run as a one-off job on the owner
// service (spec ledger-wipe-reseed, The host step). Operator
// tooling, not product: the image carries this file, deno.json,
// and deno.lock to ./host/ for one-off jobs alone, so it imports
// nothing of the repository's. It reads three URLs from the
// environment, computes a SCRAM-SHA-256 verifier for each
// login's password, and runs the step's statements in one
// transaction. No password leaves the job: the wire, the
// statement log, and pg_authid see only verifiers, and no
// line it prints names a URL, password, or verifier.
//
// The module also serves the rotation program
// (spec rotate-login-passwords, The program), which the image
// carries beside it: the verifier, the login and password
// checks, a login's quoting, the connect and the close, which
// carry their timeouts, the stepper, and the error line are
// exported here and used there, never copied.

import postgres, { PostgresError } from 'postgres';

export type HostStepInputs = {
    readonly hostUrl: string;
    readonly ownerUrl: string;
    readonly apiUrl: string;
};

export type Login = {
    readonly name: string;
    readonly password: string;
};

export type HostStepLine = Readonly<Record<string, string>>;

export type HostStepArgs = {
    readonly ownerLogin: string;
    readonly apiLogin: string;
    readonly ownerVerifier: string;
    readonly apiVerifier: string;
    readonly database: string;
};

const HOST_URL = 'FA_POSTGRES_HOST_URL';
const OWNER_URL = 'FA_POSTGRES_OWNER_URL';
const API_URL = 'FA_POSTGRES_API_URL';
const VARIABLES = [HOST_URL, OWNER_URL, API_URL] as const;

const LOGIN_PATTERN = /^fa_[a-z0-9_]+$/;
// Postgres's NAMEDATALEN less one: a longer name is truncated
// without error, so two could name one role.
const MAX_LOGIN_BYTES = 63;
// Printable ASCII, so SASLprep changes nothing on either side.
const PASSWORD_PATTERN = /^[\x20-\x7e]+$/;
// As Postgres stores a verifier; checked before a statement
// interpolates it, since a utility statement binds nothing.
const VERIFIER_PATTERN = new RegExp(
    '^SCRAM-SHA-256\\$4096:[A-Za-z0-9+/=]+'
    + '\\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$',
);

// RFC 7677: PBKDF2-HMAC-SHA-256 over 4096 iterations, 32-byte
// keys, a fresh 16-byte salt per verifier.
const SCRAM_ITERATIONS = 4096;
const SCRAM_KEY_BITS = 256;
const SALT_BYTES = 16;

// The program's own refusals, each naming a variable and
// never a value: the only messages its error line passes.
const missing = (name: string) => `missing required env ${name}`;
const notUrl = (name: string) => `${name} is not a URL`;
const badLogin = (name: string) =>
    `${name} login must match ${LOGIN_PATTERN.source}`;
const longLogin = (name: string) =>
    `${name} login must be at most ${MAX_LOGIN_BYTES} bytes`;
const badPassword = (name: string) =>
    `${name} password must be printable ASCII`;
const badVerifier = (name: string) =>
    `${name} verifier is not SCRAM-SHA-256`;

// A program's closed set: the six fixed texts for each
// variable it reads.
export function refusalsOf(
    variables: readonly string[],
): ReadonlySet<string> {
    return new Set(variables.flatMap((name) => [
        missing(name),
        notUrl(name),
        badLogin(name),
        longLogin(name),
        badPassword(name),
        badVerifier(name),
    ]));
}

const REFUSALS = refusalsOf(VARIABLES);

const HOST_STEP = 'host step';

// What a program's error line says of a failure whose own
// text it may not print.
const failed = (program: string) => `${program} failed`;

export function requiredEnv(
    read: (name: string) => string | undefined,
    name: string,
): string {
    const value = read(name);
    if (value === undefined || value === '') {
        throw new Error(missing(name));
    }
    return value;
}

export function readHostStepInputs(
    read: (name: string) => string | undefined,
): HostStepInputs {
    const [hostUrl, ownerUrl, apiUrl] = VARIABLES.map((name) =>
        requiredEnv(read, name));
    return { hostUrl: hostUrl!, ownerUrl: ownerUrl!, apiUrl: apiUrl! };
}

function checkedLogin(name: string, variable: string): string {
    if (!LOGIN_PATTERN.test(name)) {
        throw new Error(badLogin(variable));
    }
    if (new TextEncoder().encode(name).length > MAX_LOGIN_BYTES) {
        throw new Error(longLogin(variable));
    }
    return name;
}

export function parsedUrl(url: string, variable: string): URL {
    try {
        return new URL(url);
    } catch {
        // Its message quotes the URL.
        throw new Error(notUrl(variable));
    }
}

function decoded(component: string, refusal: string): string {
    try {
        return decodeURIComponent(component);
    } catch {
        throw new Error(refusal);
    }
}

export function loginOf(url: string, variable: string): Login {
    const parsed = parsedUrl(url, variable);
    const name = decoded(parsed.username, badLogin(variable));
    const password = decoded(parsed.password, badPassword(variable));
    checkedLogin(name, variable);
    if (!PASSWORD_PATTERN.test(password)) {
        throw new Error(badPassword(variable));
    }
    return { name, password };
}

function base64Of(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes));
}

async function hmac(
    key: Uint8Array<ArrayBuffer>,
    text: string,
): Promise<Uint8Array<ArrayBuffer>> {
    const hmacKey = await crypto.subtle.importKey(
        'raw',
        key,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    return new Uint8Array(await crypto.subtle.sign(
        'HMAC',
        hmacKey,
        new TextEncoder().encode(text),
    ));
}

// SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>,
// base64, as Postgres's scram_build_secret writes it.
export async function scramVerifier(
    password: string,
    salt: Uint8Array,
): Promise<string> {
    const passwordKey = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(password),
        'PBKDF2',
        false,
        ['deriveBits'],
    );
    const salted = new Uint8Array(await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            hash: 'SHA-256',
            salt: new Uint8Array(salt),
            iterations: SCRAM_ITERATIONS,
        },
        passwordKey,
        SCRAM_KEY_BITS,
    ));
    const clientKey = await hmac(salted, 'Client Key');
    const storedKey = new Uint8Array(
        await crypto.subtle.digest('SHA-256', clientKey),
    );
    const serverKey = await hmac(salted, 'Server Key');
    return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${base64Of(salt)}`
        + `$${base64Of(storedKey)}:${base64Of(serverKey)}`;
}

// The one quoting of a name a statement interpolates.
function quotedIdentifier(name: string): string {
    return '"' + name.replaceAll('"', '""') + '"';
}

// Created only when absent; the name is the role's regrole
// text, which holds no quote a login name could carry.
function guardedCreate(regrole: string, create: string): string {
    return `DO $$ BEGIN IF to_regrole('${regrole}') IS NULL`
        + ` THEN ${create}; END IF; END $$`;
}

export function quotedLogin(name: string, variable: string): string {
    return quotedIdentifier(checkedLogin(name, variable));
}

export function checkedVerifier(verifier: string, variable: string): string {
    if (!VERIFIER_PATTERN.test(verifier)) {
        throw new Error(badVerifier(variable));
    }
    return verifier;
}

export type HostStatement = {
    readonly step: string;
    readonly line: HostStepLine;
    readonly text: string;
};

// The statements in The host step's order: (1) fa_owner and
// the owner login, its verifier; (2) the self-grant; (3) the
// schema, then the database, to fa_owner — once fa_owner owns
// the database, the host has lost the CREATE on it that ALTER
// SCHEMA … OWNER needs; (4) as fa_owner, fa_api and the api
// login, its verifier; (5) CONNECT for Render's host logins;
// (6) back to fusion_angle, its SET given up.
function hostSteps(args: HostStepArgs): readonly HostStatement[] {
    const owner = quotedLogin(args.ownerLogin, OWNER_URL);
    const api = quotedLogin(args.apiLogin, API_URL);
    const ownerVerifier = checkedVerifier(args.ownerVerifier, OWNER_URL);
    const apiVerifier = checkedVerifier(args.apiVerifier, API_URL);
    const database = quotedIdentifier(args.database);
    const role = (name: string) => ({ role: name });
    return [
        {
            step: 'owner role',
            line: role('fa_owner'),
            text: guardedCreate(
                'fa_owner',
                'CREATE ROLE fa_owner NOLOGIN CREATEROLE',
            ),
        },
        {
            step: 'owner login',
            line: role(args.ownerLogin),
            text: guardedCreate(
                owner,
                `CREATE ROLE ${owner} LOGIN IN ROLE fa_owner`,
            ),
        },
        {
            step: 'owner password',
            line: role(args.ownerLogin),
            text: `ALTER ROLE ${owner} PASSWORD '${ownerVerifier}'`,
        },
        {
            step: 'self grant',
            line: role('fa_owner'),
            text: 'GRANT fa_owner TO CURRENT_USER'
                + ' WITH SET TRUE, INHERIT FALSE',
        },
        {
            step: 'schema owner',
            line: { schema: 'public', role: 'fa_owner' },
            text: 'ALTER SCHEMA public OWNER TO fa_owner',
        },
        {
            step: 'database owner',
            line: { database: args.database, role: 'fa_owner' },
            text: `ALTER DATABASE ${database} OWNER TO fa_owner`,
        },
        {
            step: 'owner session',
            line: role('fa_owner'),
            text: 'SET LOCAL ROLE fa_owner',
        },
        {
            step: 'api role',
            line: role('fa_api'),
            text: guardedCreate('fa_api', 'CREATE ROLE fa_api NOLOGIN'),
        },
        {
            step: 'api login',
            line: role(args.apiLogin),
            text: guardedCreate(
                api,
                `CREATE ROLE ${api} LOGIN IN ROLE fa_api`,
            ),
        },
        {
            step: 'api password',
            line: role(args.apiLogin),
            text: `ALTER ROLE ${api} PASSWORD '${apiVerifier}'`,
        },
        {
            step: 'host connect',
            line: {
                database: args.database,
                role: 'datadog, primaryuser, render_conn',
            },
            text: `GRANT CONNECT ON DATABASE ${database}`
                + ' TO datadog, primaryuser, render_conn',
        },
        {
            step: 'reset role',
            line: {},
            text: 'RESET ROLE',
        },
        {
            step: 'self grant set',
            line: role('fa_owner'),
            text: 'REVOKE SET OPTION FOR fa_owner FROM CURRENT_USER',
        },
    ];
}

export function hostStepStatements(
    args: HostStepArgs,
): readonly string[] {
    return hostSteps(args).map((statement) => statement.text);
}

// One error line, chosen by kind: the program's own refusal
// prints its fixed message; a Postgres server error its
// SQLSTATE and message; anything else — connection, DNS, TLS,
// timeout, driver — only the step, since its text can carry
// a URL with its login's password. A refusal is a message in
// `refusals`, the program's closed set of fixed texts: no
// other message the program itself throws prints.
export function stepErrorLineOf(
    refusals: ReadonlySet<string>,
    program: string,
    step: string,
    error: unknown,
): HostStepLine {
    if (error instanceof Error && refusals.has(error.message)) {
        return { level: 'error', step, message: error.message };
    }
    if (error instanceof PostgresError) {
        return {
            level: 'error',
            step,
            code: error.code,
            message: error.message,
        };
    }
    return { level: 'error', step, message: failed(program) };
}

// The host step's own error line.
export function errorLineOf(
    step: string,
    error: unknown,
): HostStepLine {
    return stepErrorLineOf(REFUSALS, HOST_STEP, step, error);
}

// A failure enriched with the step it happened in. Its own
// message is its program's fallback text, never the
// failure's.
export class StepFailure extends Error {
    readonly step: string;
    readonly failure: unknown;

    constructor(program: string, step: string, failure: unknown) {
        super(failed(program));
        this.step = step;
        this.failure = failure;
    }
}

// A program's stepper: it runs one step and names that step
// on what the step throws. A failure already named keeps its
// name.
export function stepperOf(
    program: string,
): <T>(step: string, run: () => Promise<T> | T) => Promise<T> {
    return async <T>(
        step: string,
        run: () => Promise<T> | T,
    ): Promise<T> => {
        try {
            return await run();
        } catch (error) {
            if (error instanceof StepFailure) {
                throw error;
            }
            throw new StepFailure(program, step, error);
        }
    };
}

const stepped = stepperOf(HOST_STEP);

// Bounds on each wait: the connect, every statement, and the
// close, so no step waits forever.
const CONNECT_TIMEOUT_SEC = 10;
const STATEMENT_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_SEC = 5;

type DatabaseRow = { readonly name: string };

export function freshSalt(): Uint8Array {
    return crypto.getRandomValues(new Uint8Array(SALT_BYTES));
}

export function connect(url: string): postgres.Sql {
    return postgres(url, {
        max: 1,
        fetch_types: false,
        onnotice: () => {},
        connect_timeout: CONNECT_TIMEOUT_SEC,
        connection: { statement_timeout: STATEMENT_TIMEOUT_MS },
    });
}

// The driver connects at its first query, so this read is
// where a connection error surfaces.
export async function currentDatabase(sql: postgres.Sql): Promise<string> {
    const rows = await sql<DatabaseRow[]>`
        SELECT current_database() AS name
    `;
    return rows[0]!.name;
}

export function disconnect(sql: postgres.Sql): Promise<void> {
    return sql.end({ timeout: CLOSE_TIMEOUT_SEC });
}

function printLine(
    write: (text: string) => void,
    line: HostStepLine,
): void {
    write(JSON.stringify({ at: new Date().toISOString(), ...line }));
}

// Each step's line, printed once the transaction commits.
async function hostStep(): Promise<readonly HostStepLine[]> {
    const inputs = await stepped('inputs', () =>
        readHostStepInputs((name) => Deno.env.get(name)));
    const owner = await stepped('inputs', () =>
        loginOf(inputs.ownerUrl, OWNER_URL));
    const api = await stepped('inputs', () =>
        loginOf(inputs.apiUrl, API_URL));
    const ownerVerifier = await stepped('owner verifier', () =>
        scramVerifier(owner.password, freshSalt()));
    const apiVerifier = await stepped('api verifier', () =>
        scramVerifier(api.password, freshSalt()));
    const sql = await stepped('connect', () => connect(inputs.hostUrl));
    try {
        const database = await stepped('connect', () =>
            currentDatabase(sql));
        const statements = await stepped('inputs', () => hostSteps({
            ownerLogin: owner.name,
            apiLogin: api.name,
            ownerVerifier,
            apiVerifier,
            database,
        }));
        await stepped('commit', () => sql.begin(async (tx) => {
            for (const statement of statements) {
                await stepped(statement.step, () =>
                    tx.unsafe(statement.text));
            }
        }));
        return [
            ...statements.map((statement) => ({
                level: 'info',
                step: statement.step,
                ...statement.line,
            })),
            { level: 'info', step: 'commit', database },
        ];
    } finally {
        await stepped('close', () => disconnect(sql));
    }
}

// A program's whole run: each line on stdout once the run
// returns them, or one error line on stderr and exit 1. A
// throw that no step named is named for the program.
export async function runProgram(
    program: string,
    refusals: ReadonlySet<string>,
    run: () => Promise<readonly HostStepLine[]>,
): Promise<void> {
    let lines: readonly HostStepLine[];
    try {
        lines = await run();
    } catch (error) {
        const failure = error instanceof StepFailure
            ? error
            : new StepFailure(program, program, error);
        printLine(
            (text) => console.error(text),
            stepErrorLineOf(
                refusals,
                program,
                failure.step,
                failure.failure,
            ),
        );
        Deno.exit(1);
    }
    for (const line of lines) {
        printLine((text) => console.log(text), line);
    }
}

if (import.meta.main) {
    await runProgram(HOST_STEP, REFUSALS, hostStep);
}
