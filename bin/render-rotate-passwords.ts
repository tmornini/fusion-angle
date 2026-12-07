// The Render rotation: what the owner login does whenever the
// operator asks, run as a one-off job on the owner service
// (spec rotate-login-passwords, The program). Operator
// tooling, not product: the image carries this file beside
// the host step's in ./host/, and it imports nothing of the
// repository's but its sibling, whose verifier, checks,
// quoting, and error line it uses and never copies. It reads
// three URLs from the environment, computes a SCRAM-SHA-256
// verifier for each login's new password, and sets both in
// one transaction. No password leaves the job: the wire, the
// statement log, and pg_authid see only verifiers, and no
// line it prints names a URL, password, or verifier.

import { PostgresError } from 'postgres';
import {
    checkedVerifier,
    connect,
    currentDatabase,
    disconnect,
    freshSalt,
    type HostStatement,
    type HostStepLine,
    type Login,
    loginOf,
    parsedUrl,
    quotedLogin,
    refusalsOf,
    requiredEnv,
    runProgram,
    scramVerifier,
    stepErrorLineOf,
    StepFailure,
    stepperOf,
} from './render-host-step.ts';

export type RotationInputs = {
    readonly ownerUrl: string;
    readonly previousOwnerUrl: string;
    readonly apiUrl: string;
};

export type RotationArgs = {
    readonly ownerLogin: string;
    readonly apiLogin: string;
    readonly ownerVerifier: string;
    readonly apiVerifier: string;
};

const OWNER_URL = 'FA_POSTGRES_OWNER_URL';
const PREVIOUS_OWNER_URL = 'FA_POSTGRES_PREVIOUS_OWNER_URL';
const API_URL = 'FA_POSTGRES_API_URL';
const VARIABLES = [OWNER_URL, PREVIOUS_OWNER_URL, API_URL] as const;

const ROTATION = 'rotation';

// The previous owner URL is the owner URL but for its password
// (Decision 8): a first run never signs in with the new one,
// so a mistyped host or database would otherwise wait for the
// next wipe.
const PAIR_REFUSAL = `${PREVIOUS_OWNER_URL} differs from`
    + ` ${OWNER_URL} beyond its password`;

// The program's closed set: the host step's six texts for each
// variable it reads, and the pair refusal.
const ROTATION_REFUSALS: ReadonlySet<string> = new Set([
    ...refusalsOf(VARIABLES),
    PAIR_REFUSAL,
]);

// Raised by Postgres, so it prints as a server error, never as
// one of the program's own refusals.
const API_PROOF_MESSAGE =
    `${API_URL} login is no fa_api member that can log in`;

export function readRotationInputs(
    read: (name: string) => string | undefined,
): RotationInputs {
    const [ownerUrl, previousOwnerUrl, apiUrl] = VARIABLES.map((name) =>
        requiredEnv(read, name));
    return {
        ownerUrl: ownerUrl!,
        previousOwnerUrl: previousOwnerUrl!,
        apiUrl: apiUrl!,
    };
}

function withoutPassword(url: URL): string {
    const cleared = new URL(url);
    cleared.password = '';
    return cleared.href;
}

// The new owner login. The pair is compared with both
// passwords cleared, so a password's escapes are no
// difference and every other component's are.
export function ownerLoginOf(
    ownerUrl: string,
    previousOwnerUrl: string,
): Login {
    const login = loginOf(ownerUrl, OWNER_URL);
    const owner = parsedUrl(ownerUrl, OWNER_URL);
    const previous = parsedUrl(previousOwnerUrl, PREVIOUS_OWNER_URL);
    if (withoutPassword(owner) !== withoutPassword(previous)) {
        throw new Error(PAIR_REFUSAL);
    }
    return login;
}

// The api login proved before any role changes (Decision 10):
// present, able to log in, and a direct fa_api member. The
// name reaches the text as its quoted regrole, as the host
// step's guarded creates take it.
function apiProof(api: string): string {
    return 'DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles r'
        + ' JOIN pg_auth_members m ON m.member = r.oid'
        + ` WHERE r.oid = to_regrole('${api}') AND r.rolcanlogin`
        + ' AND m.roleid = to_regrole(\'fa_api\'))'
        + ` THEN RAISE EXCEPTION '${API_PROOF_MESSAGE}';`
        + ' END IF; END $$';
}

// The statements in The run's order: the api proof; the owner
// login's verifier, as the login itself, since fa_owner holds
// no ADMIN on it; then, as fa_owner, the api login's.
function rotationSteps(args: RotationArgs): readonly HostStatement[] {
    const owner = quotedLogin(args.ownerLogin, OWNER_URL);
    const api = quotedLogin(args.apiLogin, API_URL);
    const ownerVerifier = checkedVerifier(args.ownerVerifier, OWNER_URL);
    const apiVerifier = checkedVerifier(args.apiVerifier, API_URL);
    const role = (name: string) => ({ role: name });
    return [
        {
            step: 'api proof',
            line: role(args.apiLogin),
            text: apiProof(api),
        },
        {
            step: 'owner password',
            line: role(args.ownerLogin),
            text: `ALTER ROLE ${owner} PASSWORD '${ownerVerifier}'`,
        },
        {
            step: 'owner session',
            line: role('fa_owner'),
            text: 'SET LOCAL ROLE fa_owner',
        },
        {
            step: 'api password',
            line: role(args.apiLogin),
            text: `ALTER ROLE ${api} PASSWORD '${apiVerifier}'`,
        },
    ];
}

export function rotationStatements(
    args: RotationArgs,
): readonly string[] {
    return rotationSteps(args).map((statement) => statement.text);
}

// The rotation's own error line.
export function rotationErrorLineOf(
    step: string,
    error: unknown,
): HostStepLine {
    return stepErrorLineOf(ROTATION_REFUSALS, ROTATION, step, error);
}

const stepped = stepperOf(ROTATION);

// The one SQLSTATE the sign-in fallback takes: Postgres
// refused the password.
const INVALID_PASSWORD = '28P01';

// Whether a failed sign-in is Postgres refusing the password,
// asked of the read's own error and never of the failure's
// step or message. No other failure is a cause to try the
// previous URL.
function refusedPassword(failure: unknown): boolean {
    return failure instanceof StepFailure
        && failure.failure instanceof PostgresError
        && failure.failure.code === INVALID_PASSWORD;
}

// The rotation's whole run (The run): each step's line, once
// the transaction commits. The owner URL is the desired state
// (Decision 3): the job signs in with it, and with the
// previous one only when Postgres refuses the new password,
// so a rerun after a commit signs in with the new URL and
// sets both verifiers again. The proof and both passwords
// are one transaction: both logins change, or neither does.
export async function rotatePasswords(
    read: (name: string) => string | undefined,
): Promise<readonly HostStepLine[]> {
    const inputs = await stepped('inputs', () =>
        readRotationInputs(read));
    const owner = await stepped('inputs', () =>
        ownerLoginOf(inputs.ownerUrl, inputs.previousOwnerUrl));
    const api = await stepped('inputs', () =>
        loginOf(inputs.apiUrl, API_URL));
    const ownerVerifier = await stepped('owner verifier', () =>
        scramVerifier(owner.password, freshSalt()));
    const apiVerifier = await stepped('api verifier', () =>
        scramVerifier(api.password, freshSalt()));
    const statements = await stepped('inputs', () => rotationSteps({
        ownerLogin: owner.name,
        apiLogin: api.name,
        ownerVerifier,
        apiVerifier,
    }));
    let variable = OWNER_URL;
    let sql = await stepped('connect', () => connect(inputs.ownerUrl));
    try {
        let database: string;
        try {
            database = await stepped('connect', () =>
                currentDatabase(sql));
        } catch (failure) {
            if (!refusedPassword(failure)) {
                throw failure;
            }
            await stepped('close', () => disconnect(sql));
            variable = PREVIOUS_OWNER_URL;
            sql = await stepped('connect', () =>
                connect(inputs.previousOwnerUrl));
            database = await stepped('connect', () =>
                currentDatabase(sql));
        }
        await stepped('commit', () => sql.begin(async (tx) => {
            for (const statement of statements) {
                await stepped(statement.step, () =>
                    tx.unsafe(statement.text));
            }
        }));
        return [
            {
                level: 'info',
                step: 'sign in',
                variable,
                role: owner.name,
                database,
            },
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

if (import.meta.main) {
    await runProgram(ROTATION, ROTATION_REFUSALS, () =>
        rotatePasswords((name) => Deno.env.get(name)));
}
