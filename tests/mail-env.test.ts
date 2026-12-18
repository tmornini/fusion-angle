import {
    assert,
    assertEquals,
    assertFalse,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { join } from '@std/path';
import { stub } from '@std/testing/mock';
import {
    MAIL_API_KEY_MALFORMED,
    MAIL_API_KEY_MISSING,
    MAIL_API_KEY_REFUSED,
    MAIL_FROM_MALFORMED,
    MAIL_STREAM_INVITATION_REFUSED,
    MAIL_STREAM_PASSWORD_RESET_REFUSED,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_TRANSPORT_MALFORMED,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    mailSenderFor,
    OUTBOX_NOT_PRIVATE,
    OUTBOX_NOT_WRITABLE,
    prepareOutbox,
    PUBLIC_ORIGIN_MALFORMED,
    readMailEnv,
} from '../server/mail-env.ts';
import { bootErrorMessage } from '../server/postgres-gate.ts';
import { scratchDirectories } from
    './fixtures/scratch-directory.ts';

// Boot's mail env: seven names, each required or refused by
// rule, and an outbox proven writable, and proven to keep
// its files from other users, before anything listens. A
// refusal is a constant, so it holds nothing of the value
// it refuses.

const scratch = scratchDirectories('fa-mail-env-');

type Env = Readonly<Record<string, string>>;

const OUTBOX = '/srv/fa-outbox';
const FROM = 'mail@fusionangle.test';
const ORIGIN = 'https://fusionangle.com';
// A key no refusal may repeat.
const KEY = 'key-that-reaches-no-message';

// A whole env over an outbox. Each test changes one name.
const WHOLE: Env = {
    FA_MAIL_TRANSPORT: 'outbox:' + OUTBOX,
    FA_MAIL_FROM: FROM,
    FA_PUBLIC_ORIGIN: ORIGIN,
};

// A stream id for each purpose, each its variable's, and
// the refusal of each beside an outbox.
const STREAMS = {
    'sign-up': 'stream-sign-up',
    'invitation': 'stream-invitation',
    'password-reset': 'stream-password-reset',
} as const;
const STREAM_VARIABLES: readonly (readonly [
    string, string, string,
])[] = [
    [
        'FA_MAIL_STREAM_SIGN_UP', STREAMS['sign-up'],
        MAIL_STREAM_SIGN_UP_REFUSED,
    ],
    [
        'FA_MAIL_STREAM_INVITATION', STREAMS['invitation'],
        MAIL_STREAM_INVITATION_REFUSED,
    ],
    [
        'FA_MAIL_STREAM_PASSWORD_RESET', STREAMS['password-reset'],
        MAIL_STREAM_PASSWORD_RESET_REFUSED,
    ],
];

// A whole env over Postmark, a stream for each purpose.
const PROVIDER: Env = {
    ...WHOLE,
    FA_MAIL_TRANSPORT: 'provider:postmark',
    FA_MAIL_API_KEY: KEY,
    ...Object.fromEntries(
        STREAM_VARIABLES.map(([name, stream]) => [name, stream]),
    ),
};

function without(env: Env, name: string): Env {
    return Object.fromEntries(
        Object.entries(env).filter(([key]) => key !== name),
    );
}

// What readMailEnv says when it refuses `env`.
function refusalOf(env: Env): string {
    return assertThrows(
        () => readMailEnv((name) => env[name]),
        Error,
    ).message;
}

Deno.test('a whole outbox env reads as its three values', () => {
    assertEquals(readMailEnv((name) => WHOLE[name]), {
        transport: { kind: 'outbox', directory: OUTBOX },
        from: FROM,
        publicOrigin: ORIGIN,
    });
});

// Each name is read once, the streams under every
// transport, as the key is.
Deno.test('readMailEnv reads its seven names and no other', () => {
    for (const env of [WHOLE, PROVIDER]) {
        const read: string[] = [];
        readMailEnv((name) => {
            read.push(name);
            return env[name];
        });
        assertEquals(read.toSorted(), [
            'FA_MAIL_API_KEY',
            'FA_MAIL_FROM',
            'FA_MAIL_STREAM_INVITATION',
            'FA_MAIL_STREAM_PASSWORD_RESET',
            'FA_MAIL_STREAM_SIGN_UP',
            'FA_MAIL_TRANSPORT',
            'FA_PUBLIC_ORIGIN',
        ]);
    }
});

Deno.test('a whole provider env reads as its key and its streams',
() => {
    assertEquals(readMailEnv((name) => PROVIDER[name]), {
        transport: { kind: 'provider', apiKey: KEY, streams: STREAMS },
        from: FROM,
        publicOrigin: ORIGIN,
    });
});

for (const [name, stream, refused] of STREAM_VARIABLES) {
    // A provider with no stream for a purpose would send it
    // on Postmark's default stream, which one pause stops
    // with every other.
    Deno.test(name + ' is required with a provider', () => {
        assertStrictEquals(
            refusalOf(without(PROVIDER, name)),
            'missing required env ' + name,
        );
        assertStrictEquals(
            refusalOf({ ...PROVIDER, [name]: '' }),
            'missing required env ' + name,
        );
    });

    // An outbox sends on no stream, so one given beside it
    // is a production env pointed at a disk by mistake.
    Deno.test(name + ' given with an outbox is refused', () => {
        const refusal = refusalOf({ ...WHOLE, [name]: stream });
        assertStrictEquals(refusal, refused);
        assert(refusal.startsWith(name + ' '), refusal);
    });

    Deno.test('an empty ' + name + ' with an outbox is no stream',
    () => {
        const env: Env = { ...WHOLE, [name]: '' };
        assertEquals(
            readMailEnv((read) => env[read]).transport,
            { kind: 'outbox', directory: OUTBOX },
        );
    });
}

for (const name of Object.keys(WHOLE)) {
    Deno.test(name + ' is required', () => {
        assertStrictEquals(
            refusalOf(without(WHOLE, name)),
            'missing required env ' + name,
        );
        assertStrictEquals(
            refusalOf({ ...WHOLE, [name]: '' }),
            'missing required env ' + name,
        );
    });
}

const MALFORMED_TRANSPORTS = [
    'smtp',
    'outbox:relative/dir',
    'outbox:',
    'outbox',
    'OUTBOX:' + OUTBOX,
    ' provider',
    'provider\n',
    'provider postmark',
    'PROVIDER:postmark',
];

for (const transport of MALFORMED_TRANSPORTS) {
    Deno.test('FA_MAIL_TRANSPORT of ' + JSON.stringify(transport)
        + ' is refused',
    () => {
        assertStrictEquals(
            refusalOf({ ...WHOLE, FA_MAIL_TRANSPORT: transport }),
            MAIL_TRANSPORT_MALFORMED,
        );
    });
}

// A production env pointed at a disk by mistake fails
// loudly, and the refusal never repeats the key.
Deno.test('a key given with an outbox is refused', () => {
    const refusal = refusalOf({ ...WHOLE, FA_MAIL_API_KEY: KEY });
    assertStrictEquals(refusal, MAIL_API_KEY_REFUSED);
    assertFalse(refusal.includes(KEY));
});

Deno.test('an empty key with an outbox is no key', () => {
    const env: Env = { ...WHOLE, FA_MAIL_API_KEY: '' };
    assertEquals(
        readMailEnv((name) => env[name]).transport,
        { kind: 'outbox', directory: OUTBOX },
    );
});

// The key is required: a provider with none would send
// nothing and say so nowhere.
Deno.test('provider without a key is refused', () => {
    for (const key of [{}, { FA_MAIL_API_KEY: '' }]) {
        assertStrictEquals(
            refusalOf({
                ...WHOLE,
                FA_MAIL_TRANSPORT: 'provider:postmark',
                ...key,
            }),
            MAIL_API_KEY_MISSING,
        );
    }
    assertStrictEquals(
        MAIL_API_KEY_MISSING,
        'missing required env FA_MAIL_API_KEY',
    );
});

// A key no header can hold would make every send throw:
// Headers refuses a line break or a NUL within a value and
// a character above U+00FF, and empties, without a word, a
// value with a line break within it and whitespace at its
// end. Boot refuses each by a constant that holds no part
// of the key.
const KEY_HEAD = 'key-head-that-reaches-no-message';
const KEY_TAIL = 'key-tail-that-reaches-no-message';

const UNHEADERABLE_KEYS: readonly (readonly [string, string])[] = [
    ['a carriage return', KEY_HEAD + '\r' + KEY_TAIL],
    ['a line feed', KEY_HEAD + '\n' + KEY_TAIL],
    ['a NUL', KEY_HEAD + '\0' + KEY_TAIL],
    ['a character above U+00FF', KEY_HEAD + '\u0100' + KEY_TAIL],
    [
        'a line feed and a trailing one',
        KEY_HEAD + '\n' + KEY_TAIL + '\n',
    ],
];

for (const [what, key] of UNHEADERABLE_KEYS) {
    Deno.test('a key holding ' + what + ' is refused', () => {
        const refusal = refusalOf({
            ...WHOLE,
            FA_MAIL_TRANSPORT: 'provider:postmark',
            FA_MAIL_API_KEY: key,
        });
        assertStrictEquals(refusal, MAIL_API_KEY_MALFORMED);
        assertFalse(refusal.includes(KEY_HEAD));
        assertFalse(refusal.includes(KEY_TAIL));
    });
}

// Headers trims whitespace from a value's ends, so a key
// with whitespace only at its ends rides its header whole,
// and is kept as it was given.
Deno.test('a key with whitespace only at its ends is accepted',
() => {
    const key = '  ' + KEY + ' \t\r\n';
    const env: Env = { ...PROVIDER, FA_MAIL_API_KEY: key };
    assertEquals(
        readMailEnv((name) => env[name]).transport,
        { kind: 'provider', apiKey: key, streams: STREAMS },
    );
});

// The key is judged as its header carries it: a leading
// line break is an end of Postmark's header, which holds
// the key alone.
Deno.test('a key with a leading line break is judged as its'
    + ' header carries it',
() => {
    const key = '\n' + KEY;
    const env: Env = { ...PROVIDER, FA_MAIL_API_KEY: key };
    assertEquals(
        readMailEnv((name) => env[name]).transport,
        { kind: 'provider', apiKey: key, streams: STREAMS },
    );
});

// The env reads, and Postmark's sender is built for it.
// Nothing is sent: no test reaches Postmark.
Deno.test('provider:postmark with a key builds a sender', () => {
    const mailEnv = readMailEnv((name) => PROVIDER[name]);
    assertEquals(
        mailEnv.transport,
        { kind: 'provider', apiKey: KEY, streams: STREAMS },
    );
    assertStrictEquals(
        typeof mailSenderFor(mailEnv).postMailMessage, 'function',
    );
});

// A provider that names no vendor, with or without a key,
// is refused by name, before its key is judged.
for (const transport of ['provider', 'provider:']) {
    Deno.test('FA_MAIL_TRANSPORT of ' + JSON.stringify(transport)
        + ' names no vendor and is refused',
    () => {
        for (const key of [{}, { FA_MAIL_API_KEY: KEY }]) {
            const refusal = refusalOf({
                ...WHOLE, FA_MAIL_TRANSPORT: transport, ...key,
            });
            assertStrictEquals(refusal, MAIL_VENDOR_MISSING);
            assertFalse(refusal.includes(KEY));
        }
    });
}

// The refusal names no part of what it refused.
for (const vendor of [
    'mailgun', 'Postmark', 'sendgrid-us', ' resend', 'resend\n',
]) {
    Deno.test('provider:' + JSON.stringify(vendor)
        + ' names a vendor this build does not know and is refused',
    () => {
        const refusal = refusalOf({
            ...WHOLE,
            FA_MAIL_TRANSPORT: 'provider:' + vendor,
            FA_MAIL_API_KEY: KEY,
        });
        assertStrictEquals(refusal, MAIL_VENDOR_UNKNOWN);
        assertFalse(refusal.includes(KEY));
    });
}

// Each transport refusal tells the operator every form that
// is accepted, the vendor by name.
Deno.test('each transport refusal names the accepted forms',
() => {
    for (const refusal of [
        MAIL_TRANSPORT_MALFORMED,
        MAIL_VENDOR_MISSING,
        MAIL_VENDOR_UNKNOWN,
    ]) {
        assert(refusal.includes('provider:postmark'), refusal);
        assert(refusal.includes('outbox:<absolute directory>'), refusal);
    }
});

const MALFORMED_FROMS = [
    'no-at-sign',
    'two@at@signs',
    '@no-local-part',
    'no-domain@',
    'a space@fusionangle.test',
    ' mail@fusionangle.test',
    'mail@fusionangle.test\n',
    'mail@fusionangle.test\r\nBcc: other@fusionangle.test',
    'mail,other@fusionangle.test',
    'mail@fusionangle.test;other',
    '<mail@fusionangle.test>',
    '"mailroom"@fusionangle.test',
];

for (const from of MALFORMED_FROMS) {
    Deno.test('FA_MAIL_FROM of ' + JSON.stringify(from)
        + ' is refused',
    () => {
        assertStrictEquals(
            refusalOf({ ...WHOLE, FA_MAIL_FROM: from }),
            MAIL_FROM_MALFORMED,
        );
    });
}

const MALFORMED_ORIGINS = [
    'http://fusionangle.com',
    'https://fusionangle.com/',
    'https://x.test/path',
    'https://x.test?q',
    'https://x.test#f',
    'https://X.test',
    'https://x.test:443',
    'https://user:password@x.test',
    'http://localhost.x.test',
    'http://192.168.1.5',
    'ftp://x.test',
    'x.test',
    'not an origin',
];

for (const origin of MALFORMED_ORIGINS) {
    Deno.test('FA_PUBLIC_ORIGIN of ' + JSON.stringify(origin)
        + ' is refused',
    () => {
        assertStrictEquals(
            refusalOf({ ...WHOLE, FA_PUBLIC_ORIGIN: origin }),
            PUBLIC_ORIGIN_MALFORMED,
        );
    });
}

const ACCEPTED_ORIGINS = [
    'https://fusionangle.com',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://[::1]:8080',
    'https://localhost',
];

for (const origin of ACCEPTED_ORIGINS) {
    Deno.test('FA_PUBLIC_ORIGIN of ' + origin + ' is accepted',
    () => {
        const env: Env = { ...WHOLE, FA_PUBLIC_ORIGIN: origin };
        assertStrictEquals(
            readMailEnv((name) => env[name]).publicOrigin,
            origin,
        );
    });
}

function modeOf(path: string): number {
    return Deno.statSync(path).mode! & 0o777;
}

function namesIn(directory: string): string[] {
    return Array.from(
        Deno.readDirSync(directory), (entry) => entry.name,
    );
}

// A directory boot makes holds live links, so it is its
// owner's alone; the probe is gone once boot has written it.
Deno.test('prepareOutbox makes the directory for its owner alone'
    + ' and leaves it empty',
async () => {
    const outbox = join(scratch(), 'made', 'fa-outbox');
    await prepareOutbox(outbox);
    assertStrictEquals(modeOf(outbox), 0o700);
    assertEquals(namesIn(outbox), []);
});

// A directory at `mode` whatever the umask, as a host
// made it before the server ran.
function foundOutbox(mode: number): string {
    const outbox = join(scratch(), 'fa-outbox');
    Deno.mkdirSync(outbox);
    Deno.chmodSync(outbox, mode);
    return outbox;
}

// A message file is 0644, so its directory is what keeps
// it: no one but the owner may list it. 0700 is what boot
// makes. Compose mounts a directory its host made 0733,
// which the image's user enters and writes and never
// lists, and the host's user then reads.
for (const mode of [0o700, 0o733, 0o711]) {
    Deno.test('prepareOutbox takes a directory of mode '
        + mode.toString(8) + ' and keeps its mode',
    async () => {
        const outbox = foundOutbox(mode);
        await prepareOutbox(outbox);
        assertStrictEquals(modeOf(outbox), mode);
        assertEquals(namesIn(outbox), []);
    });
}

// Group or others may list it, so every file's name is
// theirs to read, and the file with it. The refusal comes
// before the probe: nothing is written there.
for (const mode of [0o755, 0o777, 0o750, 0o704]) {
    Deno.test('prepareOutbox refuses a directory of mode '
        + mode.toString(8) + ', which others can list',
    async () => {
        const outbox = foundOutbox(mode);
        const refusal = await assertRejects(
            () => prepareOutbox(outbox), Error,
        );
        assertStrictEquals(refusal.message, OUTBOX_NOT_PRIVATE);
        assertStrictEquals(refusal.cause, undefined);
        assertStrictEquals(modeOf(outbox), mode);
        assertEquals(namesIn(outbox), []);
    });
}

// The link's own target is good, and is still refused:
// whoever may write the link's directory chooses where the
// next message lands. A trailing separator does not make
// boot follow it.
Deno.test('prepareOutbox refuses a symbolic link to a good'
    + ' directory',
async () => {
    const ground = scratch();
    const real = join(ground, 'real');
    Deno.mkdirSync(real);
    Deno.chmodSync(real, 0o700);
    const link = join(ground, 'fa-outbox');
    Deno.symlinkSync(real, link);
    for (const spelling of [link, link + '/']) {
        const refusal = await assertRejects(
            () => prepareOutbox(spelling), Error,
        );
        assertStrictEquals(refusal.message, OUTBOX_NOT_PRIVATE);
        assertStrictEquals(refusal.cause, undefined);
    }
    assertEquals(namesIn(real), []);
});

// Where the platform reports no mode, nothing is proven.
Deno.test('prepareOutbox refuses a directory whose mode the'
    + ' platform does not report',
async () => {
    const outbox = foundOutbox(0o700);
    const found = Deno.lstatSync(outbox);
    using _lstat = stub(
        Deno, 'lstat', () => Promise.resolve({ ...found, mode: null }),
    );
    const refusal = await assertRejects(
        () => prepareOutbox(outbox), Error,
    );
    assertStrictEquals(refusal.message, OUTBOX_NOT_PRIVATE);
    assertEquals(namesIn(outbox), []);
});

// A directory boot cannot examine is not proven either,
// and the fault's own message, which names the path, goes
// no further.
Deno.test('prepareOutbox refuses a directory it cannot examine',
async () => {
    const outbox = foundOutbox(0o700);
    using _lstat = stub(Deno, 'lstat', () =>
        Promise.reject(new Deno.errors.NotCapable(outbox)));
    const refusal = await assertRejects(
        () => prepareOutbox(outbox), Error,
    );
    assertStrictEquals(refusal.message, OUTBOX_NOT_PRIVATE);
    assertStrictEquals(refusal.cause, undefined);
    assertEquals(namesIn(outbox), []);
});

Deno.test('prepareOutbox under a read-only directory refuses',
async () => {
    const readOnly = scratch();
    Deno.chmodSync(readOnly, 0o555);
    try {
        const refusal = await assertRejects(
            () => prepareOutbox(join(readOnly, 'fa-outbox')), Error,
        );
        assertStrictEquals(refusal.message, OUTBOX_NOT_WRITABLE);
        assertStrictEquals(refusal.cause, undefined);
    } finally {
        Deno.chmodSync(readOnly, 0o755);
    }
});

// Its owner's alone, so it passes the first proof, and
// not even its owner may write it.
Deno.test('prepareOutbox on a directory it cannot write refuses',
async () => {
    const outbox = foundOutbox(0o500);
    try {
        const refusal = await assertRejects(
            () => prepareOutbox(outbox), Error,
        );
        assertStrictEquals(refusal.message, OUTBOX_NOT_WRITABLE);
    } finally {
        Deno.chmodSync(outbox, 0o755);
    }
});

Deno.test('prepareOutbox under a file refuses', async () => {
    const file = join(scratch(), 'a-file');
    Deno.writeTextFileSync(file, '');
    for (const outbox of [file, join(file, 'fa-outbox')]) {
        const refusal = await assertRejects(
            () => prepareOutbox(outbox), Error,
        );
        assertStrictEquals(refusal.message, OUTBOX_NOT_WRITABLE);
    }
});

// The sender boot builds for an outbox writes there, as
// FA_MAIL_FROM.
Deno.test("an outbox env's sender writes its directory",
async () => {
    const outbox = join(scratch(), 'fa-outbox');
    const env: Env = {
        ...WHOLE, FA_MAIL_TRANSPORT: 'outbox:' + outbox,
    };
    const mailEnv = readMailEnv((name) => env[name]);
    await prepareOutbox(outbox);
    assertEquals(
        await mailSenderFor(mailEnv).postMailMessage({
            to: 'ann@example.com',
            purpose: 'password-reset',
            subject: 'A subject',
            text: 'A text.',
        }),
        { kind: 'sent' },
    );
    const names = namesIn(outbox);
    assertStrictEquals(names.length, 1);
    assertStrictEquals(
        Deno.readTextFileSync(join(outbox, names[0]!))
            .split('\n')[0],
        'From: ' + FROM,
    );
});

// Boot prints a refusal by name only when its whole message
// is on the allowlist; anything else is 'boot failed'.
Deno.test('boot names each mail refusal', () => {
    const refusals = [
        MAIL_TRANSPORT_MALFORMED,
        MAIL_API_KEY_REFUSED,
        MAIL_API_KEY_MISSING,
        MAIL_API_KEY_MALFORMED,
        MAIL_FROM_MALFORMED,
        PUBLIC_ORIGIN_MALFORMED,
        OUTBOX_NOT_WRITABLE,
        OUTBOX_NOT_PRIVATE,
        MAIL_VENDOR_MISSING,
        MAIL_VENDOR_UNKNOWN,
        ...STREAM_VARIABLES.map(([, , refused]) => refused),
        ...[
            ...Object.keys(WHOLE),
            ...STREAM_VARIABLES.map(([name]) => name),
        ].map((name) => 'missing required env ' + name),
    ];
    assertEquals(
        refusals.map((refusal) =>
            bootErrorMessage(new Error(refusal))),
        refusals,
    );
    assertEquals(
        [
            OUTBOX_NOT_WRITABLE + ': ' + OUTBOX,
            OUTBOX_NOT_PRIVATE + ': ' + OUTBOX + ' is 0755',
            MAIL_API_KEY_REFUSED + ' ' + KEY,
            'FA_MAIL_FROM ' + FROM,
            MAIL_STREAM_SIGN_UP_REFUSED + ' ' + STREAMS['sign-up'],
        ].map((message) => bootErrorMessage(new Error(message))),
        [
            'boot failed', 'boot failed', 'boot failed',
            'boot failed', 'boot failed',
        ],
    );
});
