// What a hold does with the requests it does not hold: it
// continues each at once, and a continue Chrome refuses is
// the holding test's failure. No Chrome: the socket here
// answers as Chrome would.

import {
    assertEquals, assertInstanceOf, assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    CdpClient, CdpSession, type CdpSocket,
} from '../web-app/app/cdp-client.ts';
import { Page, withHeldRequests } from './browser/fixtures.ts';

const SESSION = 'S1';
const API_URL = '*/api/*';
const IDEAS_URL = 'http://origin.test/api/ideas/?state=active';
const TOKEN_URL = 'http://origin.test/api/authentication/token';
// What Chrome answers a continue of a request that is gone.
const REFUSAL = 'Invalid InterceptionId.';
const REFUSED_IDEAS = 'a hold could not continue GET /api/ideas/'
    + `: Error: CDP ${REFUSAL}`;
// What Chrome answers a command on a session that is gone.
const GONE = 'Session with given id not found.';
const REFUSED_DISABLE = 'a hold could not disable its interception'
    + `: Error: CDP ${GONE}`;

type Command = {
    readonly id: number;
    readonly method: string;
};

// A Chrome that answers each command in the order it came:
// an empty result, or the refusal a test names for a
// method. A method the test names late is answered only
// when the test says so.
class AnsweringSocket implements CdpSocket {
    private readonly sent: Command[] = [];
    private readonly refusals: Readonly<Record<string, string>>;
    private readonly late: ReadonlySet<string>;
    private readonly unanswered: (() => void)[] = [];
    private readonly awaited: {
        readonly method: string;
        readonly resolve: () => void;
    }[] = [];
    private onMessage:
        ((ev: { data: unknown }) => void) | null = null;

    constructor(
        refusals: Readonly<Record<string, string>> = {},
        late: ReadonlySet<string> = new Set(),
    ) {
        this.refusals = refusals;
        this.late = late;
    }

    addEventListener(
        type: 'message',
        fn: (ev: { data: unknown }) => void,
    ): void;
    addEventListener(type: 'close' | 'error', fn: () => void): void;
    addEventListener(
        type: 'message' | 'close' | 'error',
        fn: (ev: { data: unknown }) => void,
    ): void {
        if (type === 'message') {
            this.onMessage = fn;
        }
    }

    send(data: string): void {
        const command = JSON.parse(data) as Command;
        this.sent.push(command);
        const refusal = this.refusals[command.method];
        const answer = () => this.receive(
            refusal === undefined
                ? { id: command.id, result: {} }
                : { id: command.id, error: { message: refusal } },
        );
        if (this.late.has(command.method)) {
            this.unanswered.push(answer);
        } else {
            queueMicrotask(answer);
        }
        for (const waiter of this.awaited.splice(0)) {
            if (waiter.method === command.method) {
                waiter.resolve();
            } else {
                this.awaited.push(waiter);
            }
        }
    }

    // Settles once the hold has sent `method`.
    sentOf(method: string): Promise<void> {
        if (this.methods().includes(method)) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            this.awaited.push({ method, resolve });
        });
    }

    // Answers, in order, every late command sent so far.
    answerLate(): void {
        for (const answer of this.unanswered.splice(0)) {
            answer();
        }
    }

    close(): void {}

    private receive(message: object): void {
        this.onMessage?.({ data: JSON.stringify(message) });
    }

    // The page asks for `url`, and Chrome pauses the request.
    pause(requestId: string, method: string, url: string): void {
        this.receive({
            method: 'Fetch.requestPaused',
            sessionId: SESSION,
            params: { requestId, request: { method, url } },
        });
    }

    // The commands the hold sent, in order.
    methods(): readonly string[] {
        return this.sent.map((command) => command.method);
    }
}

function pageOver(socket: CdpSocket): Page {
    const client = CdpClient.fromSocket(socket);
    return new Page(
        client, new CdpSession(client, SESSION), 'T1', 'C1',
    );
}

// A hold that holds nothing, so every paused request is one
// it continues.
function passingHold(
    socket: CdpSocket, fn: () => Promise<void>,
): Promise<void> {
    return withHeldRequests(
        pageOver(socket), API_URL, () => false, fn,
    );
}

Deno.test('a hold whose continues go through settles as its body',
async () => {
    const socket = new AnsweringSocket();
    await passingHold(socket, () => {
        socket.pause('R1', 'GET', IDEAS_URL);
        return Promise.resolve();
    });
    assertEquals(socket.methods(), [
        'Fetch.enable', 'Fetch.continueRequest', 'Fetch.disable',
    ]);
});

Deno.test('a refused continue fails its hold by the request',
async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
    });
    // The first refusal is the one kept.
    const error = await assertRejects(() => passingHold(socket, () => {
        socket.pause('R1', 'GET', IDEAS_URL);
        socket.pause('R2', 'POST', TOKEN_URL);
        return Promise.resolve();
    }), Error);
    assertStrictEquals(error.message, REFUSED_IDEAS);
    assertStrictEquals(
        (error.cause as Error).message, `CDP ${REFUSAL}`,
    );
});

Deno.test('a hold that fails has let go of the page', async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
    });
    await assertRejects(() => passingHold(socket, () => {
        socket.pause('R1', 'GET', IDEAS_URL);
        return Promise.resolve();
    }));
    const sent = [
        'Fetch.enable', 'Fetch.continueRequest', 'Fetch.disable',
    ];
    assertEquals(socket.methods(), sent);
    // Detached: a request paused now is no longer its to
    // continue.
    socket.pause('R2', 'GET', IDEAS_URL);
    assertEquals(socket.methods(), sent);
});

// A hold that failed more than one way, as its failures.
async function failuresOf(
    hold: () => Promise<void>, message: string,
): Promise<readonly unknown[]> {
    const error = await assertRejects(hold, AggregateError);
    assertStrictEquals(error.message, message);
    return error.errors;
}

// The message of a failure the hold made itself.
function messageOf(failure: unknown): string {
    assertInstanceOf(failure, Error);
    return failure.message;
}

Deno.test('a body that fails keeps its error beside the refusal',
async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
    });
    const failure = new Error('the body failed');
    const [body, refused, ...rest] = await failuresOf(
        () => passingHold(socket, () => {
            socket.pause('R1', 'GET', IDEAS_URL);
            return Promise.reject(failure);
        }),
        'a hold failed in its body, then a continue',
    );
    assertStrictEquals(body, failure);
    assertStrictEquals(failure.message, 'the body failed');
    assertStrictEquals(messageOf(refused), REFUSED_IDEAS);
    assertEquals(rest, []);
});

Deno.test('a body that throws no Error keeps it beside the refusal',
async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
    });
    const [body, refused] = await failuresOf(
        () => passingHold(socket, () => {
            socket.pause('R1', 'GET', IDEAS_URL);
            return Promise.reject('the body failed');
        }),
        'a hold failed in its body, then a continue',
    );
    assertStrictEquals(body, 'the body failed');
    assertStrictEquals(messageOf(refused), REFUSED_IDEAS);
});

// A DOMException's message has only a getter: the hold
// writes to no failure it keeps.
Deno.test('a body that throws a DOMException keeps it beside the '
    + 'refusal', async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
    });
    const failure = new DOMException('the body gave up', 'AbortError');
    const [body, refused] = await failuresOf(
        () => passingHold(socket, () => {
            socket.pause('R1', 'GET', IDEAS_URL);
            return Promise.reject(failure);
        }),
        'a hold failed in its body, then a continue',
    );
    assertStrictEquals(body, failure);
    assertStrictEquals(failure.message, 'the body gave up');
    assertStrictEquals(messageOf(refused), REFUSED_IDEAS);
});

// Gravest first: the body's failure is the test's own; a
// refused continue is often why the body failed; a refused
// disable is the hold's teardown, and hides neither.
Deno.test('a refused disable comes after the body and the refusal',
async () => {
    const socket = new AnsweringSocket({
        'Fetch.continueRequest': REFUSAL,
        'Fetch.disable': GONE,
    });
    const failure = new Error('the body failed');
    const [body, refused, disabled] = await failuresOf(
        () => passingHold(socket, () => {
            socket.pause('R1', 'GET', IDEAS_URL);
            return Promise.reject(failure);
        }),
        'a hold failed in its body, then a continue, '
            + 'then its disable',
    );
    assertStrictEquals(body, failure);
    assertStrictEquals(messageOf(refused), REFUSED_IDEAS);
    assertStrictEquals(messageOf(disabled), REFUSED_DISABLE);
});

Deno.test('a refused disable alone fails its hold by name',
async () => {
    const socket = new AnsweringSocket({ 'Fetch.disable': GONE });
    const error = await assertRejects(
        () => passingHold(socket, () => Promise.resolve()), Error,
    );
    assertStrictEquals(error.message, REFUSED_DISABLE);
    assertStrictEquals(
        (error.cause as Error).message, `CDP ${GONE}`,
    );
});

// Chrome may answer a continue after the hold has sent its
// disable, and after the disable's own answer: the hold
// still waits for it, and fails by it.
Deno.test('a hold waits for a continue answered after its disable',
async () => {
    const socket = new AnsweringSocket(
        { 'Fetch.continueRequest': REFUSAL },
        new Set(['Fetch.continueRequest']),
    );
    let settled = false;
    const holding = assertRejects(() => passingHold(socket, () => {
        socket.pause('R1', 'GET', IDEAS_URL);
        return Promise.resolve();
    }), Error);
    // Marks the settling only; `holding` is awaited below.
    const mark = () => {
        settled = true;
    };
    holding.then(mark, mark);
    await socket.sentOf('Fetch.disable');
    // A task's turn: the disable's answer, a microtask, and
    // all the hold does after it have run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(settled, false, 'a hold settled before a continue'
        + ' it started was answered');
    socket.answerLate();
    const error = await holding;
    assertStrictEquals(error.message, REFUSED_IDEAS);
});
