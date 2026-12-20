import { assertEquals, assertThrows } from '@std/assert';
import {
    validateMemberPiiEntity,
    validateMemberPiiWrite,
} from '../api/validators.ts';
import { ADDRESS_MALFORMED } from '../shared/mailbox.ts';
import {
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
} from '../shared/text-rules.ts';
import { ValidationError } from '../shared/types.ts';
import { NAMES_REFUSED } from './fixtures/display-names.ts';

const ADA = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};

function refused(
    body: Record<string, unknown>,
    message: string,
): void {
    const error = assertThrows(
        () => validateMemberPiiWrite(body),
        ValidationError,
    );
    assertEquals(error.message, message);
}

Deno.test(
    "a member's body is trimmed and its address normalized",
    () => {
        assertEquals(
            validateMemberPiiWrite({
                name: '  Ada Lovelace ', email: ' Ada@Example.COM ',
                phone: ' +44 20 7946 0000 ', bio: ' Counts. ',
            }),
            ADA,
        );
    },
);

Deno.test(
    "a member's body takes empty phone, bio, and email",
    () => {
        assertEquals(
            validateMemberPiiWrite({
                name: 'Ada', email: '', phone: '', bio: '',
            }),
            { name: 'Ada', email: '', phone: '', bio: '' },
        );
    },
);

Deno.test(
    'the pending-era body admits an empty name and no other write'
        + ' does',
    () => {
        assertEquals(
            validateMemberPiiEntity({
                name: '', email: 'ada@example.com',
                phone: '', bio: '',
            }),
            { name: '', email: 'ada@example.com', phone: '', bio: '' },
        );
        refused(
            { name: '', email: 'ada@example.com', phone: '', bio: '' },
            PERSON_NAME_REFUSED,
        );
        refused(
            {
                name: '   ', email: 'ada@example.com',
                phone: '', bio: '',
            },
            PERSON_NAME_REFUSED,
        );
    },
);

Deno.test('each field the rule refuses names its rule', () => {
    for (const name of NAMES_REFUSED) {
        refused({ ...ADA, name }, PERSON_NAME_REFUSED);
    }
    refused({ ...ADA, phone: '+1 555\n0100' }, PHONE_REFUSED);
    refused({ ...ADA, bio: 'Leads\u202ethe team' }, BIO_REFUSED);
    refused({ ...ADA, email: 'not a mailbox' }, ADDRESS_MALFORMED);
    const error = assertThrows(
        () => validateMemberPiiEntity({
            ...ADA, email: 'not a mailbox',
        }),
        ValidationError,
    );
    assertEquals(error.message, ADDRESS_MALFORMED);
});

Deno.test('a body of other keys is refused', () => {
    refused(
        { ...ADA, title: 'x' },
        'unexpected key "title" for MemberPii',
    );
    refused(
        { name: 'Ada', email: '', phone: '' },
        'missing required key "bio" for MemberPii',
    );
    refused(
        { ...ADA, id: 'x' },
        'unexpected key "id" for MemberPii',
    );
    refused(
        { ...ADA, name: 7 },
        'expected string for name, got number',
    );
});
