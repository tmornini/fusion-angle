import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    changedFields, contactFailedWords, profileFailedWords,
} from '../web-app/app/human-save-words.ts';
import { HumanMember } from '../shared/types.ts';
import { RequestError } from '../shared/http-errors.ts';
import { makeHumanMember } from './member-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';

const MEMBER = makeHumanMember('hw_1', 'Sarah Chen');
const PROFILE = MEMBER.profile();
if (!PROFILE.present) throw new Error('the fixture has a profile');
// The form as it opens, with nothing typed.
const UNTOUCHED = {
    title: PROFILE.title,
    department: PROFILE.department,
    strengths: [...PROFILE.strengths],
    name: 'Sarah Chen',
    phone: '',
    bio: '',
};

Deno.test('an untouched form changes no field', () => {
    assertEquals(
        changedFields(UNTOUCHED, MEMBER), { profile: [], contact: [] },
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
        { present: false }, { deleted: true }, MEMBER.membership,
    );
    const blank = {
        title: '', department: '', strengths: [],
        name: '', phone: '', bio: '',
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
