import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    changedFields, contactFailedWords, profileFailedWords,
} from '../web-app/app/human-save-words.ts';
import { refusalWordOf } from '../web-app/app/error-helpers.ts';
import { HumanMember } from '../shared/types.ts';
import {
    HTTP_TOO_MANY_REQUESTS,
    RequestError,
} from '../shared/http-errors.ts';
import { WRITE_BUDGET_SPENT } from '../api/write-budget.ts';
import {
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
} from '../shared/text-rules.ts';
import { makeHumanMember } from './member-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';

const MEMBER = makeHumanMember('hw_1', 'Sarah Chen');
const PROFILE = MEMBER.profile();
if (!PROFILE.present) throw new Error('the fixture has a profile');
// The form as it opens, with nothing typed.
const UNTOUCHED = {
    title: PROFILE.title,
    department: PROFILE.department,
    strengths: [...PROFILE.strengths],
    name: 'Sarah Chen',
    email: 'hw_1@example.com',
    phone: '',
    bio: '',
};

Deno.test('an untouched form changes no field', () => {
    assertEquals(
        changedFields(UNTOUCHED, MEMBER), { profile: [], contact: [] },
    );
});

Deno.test('an address change alone is a contact change', () => {
    assertEquals(
        changedFields(
            { ...UNTOUCHED, email: 'sarah@example.com' }, MEMBER,
        ),
        { profile: [], contact: ['email'] },
    );
});

Deno.test('each changed field is named in its own document', () => {
    assertEquals(
        changedFields({
            ...UNTOUCHED,
            title: 'Chief',
            strengths: [...UNTOUCHED.strengths, 'Listening'],
            phone: '+1 (555) 987-6543',
            bio: 'Leads the data team.',
        }, MEMBER),
        {
            profile: ['title', 'strengths'],
            contact: ['phone', 'bio'],
        },
    );
});

Deno.test('a member with neither document is held as blank', () => {
    const bare = new HumanMember(
        { id: MEMBER.idForLink(), type: 'human' },
        { present: false }, { present: false }, MEMBER.membership,
    );
    const blank = {
        title: '', department: '', strengths: [],
        name: '', email: '', phone: '', bio: '',
    };
    assertEquals(
        changedFields(blank, bare), { profile: [], contact: [] },
    );
    assertEquals(
        changedFields({ ...blank, name: 'New Name' }, bare),
        { profile: [], contact: ['name'] },
    );
});

function refused(status: number): RequestError {
    return new RequestError(
        'If-Match does not match the current document at /x',
        status, responseMessage({ error: 'refused' }),
    );
}

// A refusal the server explains, in its own words, which the
// form says as a sentence; and one that explains nothing.
const NAME_REFUSAL = new RequestError(
    PERSON_NAME_REFUSED + ' (/x)', 400,
    responseMessage({ error: PERSON_NAME_REFUSED }),
);
const NAME_REASON = 'A name is 1 to 100 characters on one line,'
    + ' with no formatting characters.';
function refusedWith(answer: HttpMessage<unknown>): RequestError {
    return new RequestError(' (/x)', 400, answer);
}

// A 400 that gives no reason the form can say: none, an edge's
// page that is not JSON, a JSON null, an `error` that is not
// text, and an empty one.
const NO_REASONS: readonly (readonly [string, RequestError])[] = [
    ['no reason', refusedWith(responseMessage({}))],
    ['an html page', refusedWith(
        responseMessage('<html>Bad Request</html>')
            .withFieldPut('content-type', 'text/html'),
    )],
    ['a null body', refusedWith(responseMessage(null))],
    ['an error that is not text',
        refusedWith(responseMessage({ error: { code: 1 } }))],
    ['an empty error', refusedWith(responseMessage({ error: '' }))],
];

// A write refused because the day's budget is spent: the
// server's reason says when to try again, and the form says
// it. One that gives no reason keeps the form's own words.
const BUDGET_SPENT = new RequestError(
    WRITE_BUDGET_SPENT + ' (/x)', HTTP_TOO_MANY_REQUESTS,
    responseMessage(
        { error: WRITE_BUDGET_SPENT }, { 'retry-after': '3600' },
        HTTP_TOO_MANY_REQUESTS,
    ),
);
const BUDGET_REASON = 'Too much was written today, try again'
    + ' tomorrow.';
const TOO_MANY_UNEXPLAINED = new RequestError(
    ' (/x)', HTTP_TOO_MANY_REQUESTS,
    responseMessage({}, {}, HTTP_TOO_MANY_REQUESTS),
);

const PHONE = { profile: [], contact: ['phone'] };
const TITLE_AND_PHONE = { profile: ['title'], contact: ['phone'] };
// A 412 or an outcome unknown claims nothing of what is
// stored: a lost answer's write may have landed, and a retry
// then meets its own head.
const SEE_STORED = 'Cancel to see what is stored, then edit again.';
const NO_ANSWER = new TypeError('Failed to fetch');

const PROFILE_WORDS: readonly (readonly [string, unknown, string])[] = [
    ['412', refused(412),
        `This member changed since you opened it. ${SEE_STORED}`],
    ['403', refused(403),
        'Nothing was saved. You may not change this member.'],
    ['404', refused(404), 'Nothing was saved. It is no longer there.'],
    ['410', refused(410), 'Nothing was saved. It is no longer there.'],
    ['409', refused(409), 'Nothing was saved. Try again.'],
    ['400', NAME_REFUSAL, `Nothing was saved. ${NAME_REASON}`],
    ['a spent day\'s budget', BUDGET_SPENT,
        `Nothing was saved. ${BUDGET_REASON}`],
    ['a 429 with no reason', TOO_MANY_UNEXPLAINED,
        'Nothing was saved. Try again.'],
    ...NO_REASONS.map(([name, err]) => [
        '400 with ' + name, err,
        'The changes might not have been saved. Try again.',
    ] as const),
    ['500', refused(500),
        'The changes might not have been saved. Try again.'],
    ['503', refused(503),
        'The changes might not have been saved. Try again.'],
    ['no answer', NO_ANSWER,
        'The changes might not have been saved. Try again.'],
];

for (const [name, err, words] of PROFILE_WORDS) {
    Deno.test(`a profile that met ${name} says so`, () => {
        assertStrictEquals(profileFailedWords(err), words);
    });
}

const CONTACT_WORDS: readonly (readonly [string, unknown, string])[] = [
    ['412', refused(412), 'This person\'s contact details changed'
        + ` since you opened them. ${SEE_STORED}`],
    ['403', refused(403), 'Not saved: phone. You may not change'
        + ' this person\'s contact details.'],
    ['404', refused(404), 'Not saved: phone. It is no longer there.'],
    ['410', refused(410), 'Not saved: phone. It is no longer there.'],
    ['409', refused(409), 'Not saved: phone. Try again.'],
    ['400', NAME_REFUSAL, `Not saved: phone. ${NAME_REASON}`],
    ['a spent day\'s budget', BUDGET_SPENT,
        `Not saved: phone. ${BUDGET_REASON}`],
    ['a 429 with no reason', TOO_MANY_UNEXPLAINED,
        'Not saved: phone. Try again.'],
    ...NO_REASONS.map(([name, err]) => [
        '400 with ' + name, err,
        'Might not have been saved: phone. Try again.',
    ] as const),
    ['500', refused(500),
        'Might not have been saved: phone. Try again.'],
    ['503', refused(503),
        'Might not have been saved: phone. Try again.'],
    ['no answer', NO_ANSWER,
        'Might not have been saved: phone. Try again.'],
];

for (const [name, err, words] of CONTACT_WORDS) {
    Deno.test(`contact details that met ${name} say what landed`, () => {
        assertStrictEquals(contactFailedWords(PHONE, err), words);
        assertStrictEquals(
            contactFailedWords(TITLE_AND_PHONE, err),
            `Saved: title. ${words}`,
        );
    });
}

// A phone or a bio the rule refuses is named, with the rule
// it broke, as the person reads it.
Deno.test('a refused phone and a refused bio each say why', () => {
    const refusal = (reason: string) => new RequestError(
        reason + ' (/x)', 400, responseMessage({ error: reason }),
    );
    assertStrictEquals(
        contactFailedWords(PHONE, refusal(PHONE_REFUSED)),
        'Not saved: phone. A phone number is at most 40'
            + ' characters on one line, with no formatting'
            + ' characters.',
    );
    assertStrictEquals(
        contactFailedWords(
            { profile: ['title'], contact: ['bio'] },
            refusal(BIO_REFUSED),
        ),
        'Saved: title. Not saved: bio. A bio is at most 2,000'
            + ' characters, with no formatting characters.',
    );
});

// The one reader of a refusal's words, the set-password
// page's too: what the answer says, and never a throw.
Deno.test('a refusal\'s words are what its answer says, or none',
() => {
    assertStrictEquals(
        refusalWordOf(NAME_REFUSAL), PERSON_NAME_REFUSED,
    );
    const words = NO_REASONS.map(([, err]) => refusalWordOf(err));
    assertEquals(
        words, [undefined, undefined, undefined, undefined, ''],
    );
});
