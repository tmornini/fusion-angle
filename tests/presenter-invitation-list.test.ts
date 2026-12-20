import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import {
    acceptFieldNamed,
    acceptFieldOf,
    type AcceptForm,
    buildInviteReport,
    InvitationListPresenter,
    invitationDeliverySentence,
    refusedRow,
    SentInvitationsPresenter,
} from '../web-app/app/presenters/invitation-list.ts';
import type { SentInvitation } from '../client/index.ts';
import type { MembershipEntity } from '../shared/types.ts';
import { ADDRESS_MALFORMED } from '../shared/mailbox.ts';
import {
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
} from '../shared/text-rules.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { responseMessage } from
    './fixtures/response-message.ts';

function heldMessage(
    id: string,
): HttpMessage<MembershipEntity> {
    return responseMessage({
        id,
        organization_id: 'BBjWJsjYIDkTRKIIPrzWRw',
        identity_id: 'toccYYkLEABmlbpHJalgtQ',
        type: 'member',
        state: 'pending',
        at: '2026-01-01T00:00:00.000000Z',
        expires_at: '2099-12-31T00:00:00.000000Z',
    });
}

// invitation-list.ts never reads localStorage (checked
// against the full product tree); window/document are
// stubbed because these presenters' render() walks a real
// DOM element.
globalThis.window = {
    addEventListener: () => {},
} as unknown as Window & typeof globalThis;
// @ts-expect-error — Node global stub
globalThis.document = { addEventListener: () => {} };

function record(): {
    container: HTMLElement;
    html: () => string;
} {
    let value = '';
    const el = {
        set innerHTML(v: string) {
            value = v;
        },
        get innerHTML(): string {
            return value;
        },
    };
    return {
        container: el as unknown as HTMLElement,
        html: () => value,
    };
}

const PENDING = {
    id: 'jEoYCFtPjXFEgZqZNtOcEA',
    organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
    invitedAt: '2026-01-01T00:00:00.000000Z',
    expiresAt: '2099-12-31T00:00:00.000000Z',
    state: 'pending' as const,
    message: heldMessage('jEoYCFtPjXFEgZqZNtOcEA'),
};

Deno.test('a pending invitation shows the absence marker'
    + ' and Accept / Decline', () => {
    const rec = record();
    new InvitationListPresenter([PENDING], undefined).render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-invitation-id="jEoYCFtPjXFEgZqZNtOcEA"/);
    assertMatch(out, /—/);
    assertNotMatch(out, /Invited by/);
    assertMatch(out, /data-invitation-action="accept"/);
    assertMatch(out, /data-invitation-action="decline"/);
    assertMatch(out, /Pending/);
    assertMatch(out, /expires in \d+ days/);
    assertNotMatch(out, /Expires Dec 31/);
});

Deno.test('a pending invitation names its organization'
    + ' and inviter', () => {
    const rec = record();
    new InvitationListPresenter([{
        ...PENDING,
        organizationName: 'Stark Industries',
        inviterName: 'Tony Stark',
    }], undefined).render(rec.container);
    const out = rec.html();
    assertMatch(out, /Stark Industries/);
    assertMatch(out, /Invited by Tony Stark · /);
    assertNotMatch(out, /—/);
    assertMatch(out, /expires in \d+ days/);
});

Deno.test('a name with markup is escaped on the card', () => {
    const rec = record();
    new InvitationListPresenter([{
        ...PENDING,
        organizationName: '<b>Stark</b>',
        inviterName: '<i>Tony</i>',
    }], undefined).render(rec.container);
    const out = rec.html();
    assertNotMatch(out, /<b>Stark/);
    assertNotMatch(out, /<i>Tony/);
    assertMatch(out, /&lt;b&gt;Stark/);
    assertMatch(out, /Invited by &lt;i&gt;Tony/);
});

Deno.test('a row with one name shows that name alone', () => {
    const organization = record();
    new InvitationListPresenter([{
        ...PENDING,
        organizationName: 'Stark Industries',
    }], undefined).render(organization.container);
    assertMatch(organization.html(), /Stark Industries/);
    assertNotMatch(organization.html(), /Invited by/);
    const inviter = record();
    new InvitationListPresenter([{
        ...PENDING,
        inviterName: 'Tony Stark',
    }], undefined).render(inviter.container);
    assertMatch(inviter.html(), /Invited by Tony Stark · /);
    assertMatch(inviter.html(), /—/);
});

Deno.test('a refused row keeps its names and drops its'
    + ' expiry', () => {
    const revoked = {
        id: PENDING.id,
        organizationId: PENDING.organizationId,
        invitedAt: PENDING.invitedAt,
        state: 'revoked' as const,
        message: heldMessage(PENDING.id),
    };
    const row = refusedRow({
        ...PENDING,
        organizationName: 'Stark Industries',
        inviterName: 'Tony Stark',
    }, revoked);
    assertEquals(row, {
        ...revoked,
        organizationName: 'Stark Industries',
        inviterName: 'Tony Stark',
    });
    assert(!('expiresAt' in row));
    const rec = record();
    new InvitationListPresenter([row], undefined).render(rec.container);
    const out = rec.html();
    assertMatch(out, /Revoked/);
    assertMatch(out, /Invited by Tony Stark/);
    assertNotMatch(out, /expires in/);
    const bare = refusedRow(PENDING, revoked);
    assert(!('organizationName' in bare));
    assert(!('inviterName' in bare));
});

Deno.test('an expired pending invitation does not show',
() => {
    const rec = record();
    new InvitationListPresenter([{
        ...PENDING,
        expiresAt: '2020-01-01T00:00:00.000000Z',
    }], undefined).render(rec.container);
    const out = rec.html();
    assertMatch(out, /No invitations/);
    assertNotMatch(out, /data-invitation-id=/);
    assertNotMatch(out, /data-invitation-action="accept"/);
});

Deno.test('a non-pending invitation offers no actions', () => {
    const rec = record();
    new InvitationListPresenter([
        { ...PENDING, state: 'accepted' as const },
    ], undefined).render(rec.container);
    const out = rec.html();
    assertMatch(out, /Accepted/);
    assertNotMatch(out, /data-invitation-action="accept"/);
    assertNotMatch(out,
        /data-invitation-action="decline"/);
});

Deno.test('an absent inviter omits the Invited by line', () => {
    const rec = record();
    new InvitationListPresenter([{
        id: 'inv3',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'pending' as const,
        message: heldMessage('inv3'),
    }], undefined).render(rec.container);
    assertNotMatch(rec.html(), /Invited by/);
});

Deno.test('the org name renders the absence glyph', () => {
    const rec = record();
    new InvitationListPresenter([{
        id: 'inv4',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'pending' as const,
        message: heldMessage('inv4'),
    }], undefined).render(rec.container);
    assertMatch(rec.html(), /—/);
});

Deno.test('an empty invitee list shows the empty state', () => {
    const rec = record();
    new InvitationListPresenter([], undefined).render(rec.container);
    assertMatch(rec.html(), /No invitations/);
});

const OTHER_ID = 'kLmNoPqRsTuVwXyZaBcDeF';
const OTHER = {
    ...PENDING,
    id: OTHER_ID,
    message: heldMessage(OTHER_ID),
};

const FILL = {
    name: 'Riley Okafor',
    email: 'riley.okafor@example.net',
    phone: '+1 (555) 310-6642',
    bio: 'Independent consultant',
};

function openForm(
    refusals: AcceptForm['refusals'],
): AcceptForm {
    return { id: PENDING.id, fields: FILL, refusals, sending: false };
}

// One row's markup: from its own id to the next row's.
function rowOf(out: string, id: string): string {
    const start = out.indexOf(`data-invitation-id="${id}"`);
    assert(start !== -1, `no row ${id}`);
    const next = out.indexOf('data-invitation-id=', start + 1);
    return out.slice(start, next === -1 ? out.length : next);
}

// One element's opening tag, by its id.
function tagOf(out: string, element: string, id: string): string {
    const tag = new RegExp(
        `<${element}\\b[^>]*\\bid="${id}"[^>]*>`,
    ).exec(out);
    if (tag === null) throw new Error(`no ${element} #${id}`);
    return tag[0];
}

// One opening tag that names `marker`, its white space run
// together: a tag the presenter writes over several lines
// reads as one.
function tagNaming(out: string, element: string, marker: string): string {
    const tag = new RegExp(`<${element}\\b[^>]*${marker}[^>]*>`).exec(out);
    if (tag === null) throw new Error(`no ${element} ${marker}`);
    return tag[0].replace(/\s+/g, ' ');
}

// Each control's whole opening tag over FILL, refused nowhere.
const CLEAN_CONTROL_TAGS: Readonly<Record<string, string>> = {
    name: '<input class="input" id="accept-name" type="text"'
        + ' autocomplete="name" data-accept-field="name"'
        + ' value="Riley Okafor" aria-describedby="accept-name-error"'
        + ' aria-required="true" />',
    email: '<input class="input" id="accept-email" type="email"'
        + ' autocomplete="email" data-accept-field="email"'
        + ' value="riley.okafor@example.net"'
        + ' aria-describedby="accept-email-error" />',
    phone: '<input class="input" id="accept-phone" type="tel"'
        + ' autocomplete="tel" data-accept-field="phone"'
        + ' value="+1 (555) 310-6642"'
        + ' aria-describedby="accept-phone-error" />',
    bio: '<textarea class="textarea" id="accept-bio" rows="3"'
        + ' data-accept-field="bio"'
        + ' aria-describedby="accept-bio-error">',
};

// Phone's whole opening tag, refused.
const REFUSED_PHONE_TAG = '<input class="input input-error"'
    + ' id="accept-phone" type="tel" autocomplete="tel"'
    + ' data-accept-field="phone" value="+1 (555) 310-6642"'
    + ' aria-describedby="accept-phone-error" aria-invalid="true" />';

// A field's error line's whole opening tag, holding no words.
const cleanErrorLineTag = (field: string): string =>
    `<p class="text-sm text-error mt-1 hidden" id="accept-${field}-error"`
    + ' role="alert">';

// Phone's error line's whole opening tag, holding its words.
const REFUSED_PHONE_ERROR_LINE_TAG =
    '<p class="text-sm text-error mt-1" id="accept-phone-error"'
    + ' role="alert">';

// Bio's whole opening tag, refused: the class the stylesheet's
// `.textarea.input-error` rule reads.
const REFUSED_BIO_TAG = '<textarea class="textarea input-error"'
    + ' id="accept-bio" rows="3" data-accept-field="bio"'
    + ' aria-describedby="accept-bio-error" aria-invalid="true">';

// Bio's error line's whole opening tag, holding its words.
const REFUSED_BIO_ERROR_LINE_TAG =
    '<p class="text-sm text-error mt-1" id="accept-bio-error"'
    + ' role="alert">';

// The words a field's error line holds.
function errorWordsOf(out: string, field: string): string {
    const line = new RegExp(
        `<p\\b[^>]*\\bid="accept-${field}-error"[^>]*>([^<]*)</p>`,
    ).exec(out);
    if (line === null) throw new Error(`no error line ${field}`);
    return line[1]!.trim();
}

Deno.test('an open accept form holds its fill and replaces'
    + ' Accept and Decline', () => {
    const rec = record();
    new InvitationListPresenter([
        { ...PENDING, organizationName: 'Stark Industries' },
        OTHER,
    ], openForm({})).render(rec.container);
    const out = rec.html();
    const open = rowOf(out, PENDING.id);
    assertMatch(out, new RegExp(
        'class="list-detail-row flex flex-col gap-3"'
            + ' data-invitation-id="' + PENDING.id + '"',
    ));
    assertMatch(open, /class="flex items-center gap-4 w-full"/);
    assertStrictEquals(
        tagNaming(open, 'form', 'data-accept-form'),
        '<form data-accept-form novalidate class="flex flex-col gap-3">',
    );
    assertStrictEquals(
        /<p\b[^>]*>(?=The members of )/.exec(open)?.[0],
        '<p class="text-sm text-muted">',
    );
    assertMatch(
        open,
        /The members of Stark Industries read these details\./,
    );
    for (const field of ['name', 'email', 'phone']) {
        assertStrictEquals(
            tagOf(open, 'input', `accept-${field}`),
            CLEAN_CONTROL_TAGS[field],
        );
    }
    assertStrictEquals(
        tagOf(open, 'textarea', 'accept-bio'), CLEAN_CONTROL_TAGS['bio'],
    );
    assertStringIncludes(
        open,
        CLEAN_CONTROL_TAGS['bio'] + 'Independent consultant</textarea>',
    );
    for (const field of ['name', 'email', 'phone', 'bio']) {
        assertMatch(open, new RegExp(
            `<label class="label mb-2 block" for="accept-${field}">`,
        ));
        assertStrictEquals(
            tagOf(open, 'p', `accept-${field}-error`),
            cleanErrorLineTag(field),
        );
        assertStrictEquals(errorWordsOf(open, field), '');
    }
    assertNotMatch(open, /input-error|aria-invalid/);
    assertStrictEquals(
        tagNaming(open, 'button', 'data-invitation-action="send-accept"'),
        '<button type="submit" class="btn btn-primary btn-sm"'
            + ' id="accept-submit" data-invitation-action="send-accept" >',
    );
    assertMatch(open, />Accept invitation</);
    assertStrictEquals(
        tagNaming(open, 'button', 'data-invitation-action="cancel-accept"'),
        '<button type="button" class="btn btn-secondary btn-sm"'
            + ' data-invitation-action="cancel-accept" >',
    );
    assertMatch(open, />Cancel</);
    assertNotMatch(open, /data-invitation-action="accept"/);
    assertNotMatch(open, /data-invitation-action="decline"/);
    const other = rowOf(out, OTHER_ID);
    assertMatch(other, /data-invitation-action="accept"/);
    assertMatch(other, /data-invitation-action="decline"/);
    assertNotMatch(other, /data-accept-form/);
    assertMatch(out, new RegExp(
        'class="list-detail-row flex items-center gap-4"'
            + ' data-invitation-id="' + OTHER_ID + '"',
    ));
    const unnamed = record();
    new InvitationListPresenter([PENDING], openForm({}))
        .render(unnamed.container);
    assertMatch(
        unnamed.html(),
        /The members of this organization read these details\./,
    );
});

Deno.test('a refused field shows its words under it', () => {
    const rec = record();
    new InvitationListPresenter(
        [PENDING], openForm({ phone: PHONE_REFUSED }),
    ).render(rec.container);
    const out = rec.html();
    assertStrictEquals(errorWordsOf(out, 'phone'), PHONE_REFUSED);
    assertStrictEquals(
        tagOf(out, 'p', 'accept-phone-error'),
        REFUSED_PHONE_ERROR_LINE_TAG,
    );
    assertStrictEquals(
        tagOf(out, 'input', 'accept-phone'), REFUSED_PHONE_TAG,
    );
    for (const field of ['name', 'email']) {
        assertStrictEquals(
            tagOf(out, 'input', `accept-${field}`),
            CLEAN_CONTROL_TAGS[field],
        );
        assertStrictEquals(
            tagOf(out, 'p', `accept-${field}-error`),
            cleanErrorLineTag(field),
        );
    }
    assertStrictEquals(
        tagOf(out, 'textarea', 'accept-bio'), CLEAN_CONTROL_TAGS['bio'],
    );
    assertStrictEquals(
        tagOf(out, 'p', 'accept-bio-error'), cleanErrorLineTag('bio'),
    );
});

Deno.test('a refused bio shows its words under it', () => {
    const rec = record();
    new InvitationListPresenter(
        [PENDING], openForm({ bio: BIO_REFUSED }),
    ).render(rec.container);
    const out = rec.html();
    assertStrictEquals(errorWordsOf(out, 'bio'), BIO_REFUSED);
    assertStrictEquals(
        tagOf(out, 'p', 'accept-bio-error'), REFUSED_BIO_ERROR_LINE_TAG,
    );
    assertStrictEquals(
        tagOf(out, 'textarea', 'accept-bio'), REFUSED_BIO_TAG,
    );
});

Deno.test('an accept form in flight draws its submit disabled', () => {
    for (const sending of [true, false]) {
        const rec = record();
        new InvitationListPresenter(
            [PENDING], { ...openForm({}), sending },
        ).render(rec.container);
        const submit = tagNaming(
            rec.html(), 'button', 'data-invitation-action="send-accept"',
        );
        assertStrictEquals(/ disabled[ >]/.test(submit), sending, submit);
    }
});

Deno.test('acceptFieldOf names each field\'s refusal', () => {
    assertStrictEquals(acceptFieldOf(PERSON_NAME_REFUSED), 'name');
    assertStrictEquals(acceptFieldOf(ADDRESS_MALFORMED), 'email');
    assertStrictEquals(acceptFieldOf(PHONE_REFUSED), 'phone');
    assertStrictEquals(acceptFieldOf(BIO_REFUSED), 'bio');
    assertStrictEquals(acceptFieldOf('other'), undefined);
});

Deno.test('acceptFieldNamed narrows each field\'s name', () => {
    for (const field of ['name', 'email', 'phone', 'bio']) {
        assertStrictEquals(acceptFieldNamed(field), field);
    }
    assertStrictEquals(acceptFieldNamed('other'), undefined);
    assertStrictEquals(acceptFieldNamed(undefined), undefined);
});

// What a person types and what their identity holds reach the
// card as text, never as markup.
Deno.test('the accept form draws its fill and the organization'
    + ' name as text', () => {
    const markup = '"><img src=x onerror=alert(1)>';
    const rec = record();
    new InvitationListPresenter([
        { ...PENDING, organizationName: markup },
    ], {
        id: PENDING.id,
        fields: {
            name: markup, email: markup, phone: markup, bio: markup,
        },
        refusals: { name: markup },
        sending: false,
    }).render(rec.container);
    const out = rec.html();
    assertNotMatch(out, /<img/);
    assertStrictEquals(
        out.split('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;')
            .length,
        8,
    );
});

Deno.test('an open accept form on an expired invitation does not'
    + ' show', () => {
    const rec = record();
    new InvitationListPresenter([{
        ...PENDING,
        expiresAt: '2020-01-01T00:00:00.000000Z',
    }], openForm({})).render(rec.container);
    const out = rec.html();
    assertMatch(out, /No invitations/);
    assertNotMatch(out, /data-accept-form/);
});

Deno.test('a sent invitation shows the absence marker'
    + ' and Revoke', () => {
    const rec = record();
    new SentInvitationsPresenter([
        {
            id: 'inv2',
            organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
            identityId: 'toccYYkLEABmlbpHJalgtQ',
            invitedAt: '2026-01-01T00:00:00.000000Z',
            state: 'pending' as const,
            message: heldMessage('inv2'),
        },
    ], 'pending').render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-invitation-id="inv2"/);
    assertMatch(out, /—/);
    assertNotMatch(out, /sarah@x\.com/);
    assertMatch(out, /data-invitation-action="revoke"/);
});

// The view joins no name on an invitation (spec decision
// 7): the address is the row's title, and appears once.
Deno.test('a sent invitation shows the invitee address',
() => {
    const rec = record();
    new SentInvitationsPresenter([{
        id: 'inv-addressed',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'pending' as const,
        inviteeEmail: 'riley.okafor@example.net',
        expiresAt: '2099-12-31T00:00:00.000000Z',
        message: heldMessage('inv-addressed'),
    }], 'pending').render(rec.container);
    const out = rec.html();
    assertMatch(out, new RegExp(
        '<p class="font-medium break-anywhere">\\s*'
            + 'riley\\.okafor@example\\.net\\s*</p>',
    ));
    assertStrictEquals(out.split('riley.okafor@example.net').length, 2);
    assertMatch(out, /Invited Jan 1, 2026/);
    assertMatch(out, /expires in \d+ days/);
    assertNotMatch(out, /Expires Dec 31/);
    assertNotMatch(out, />—</);
});

Deno.test('an expired sent pending invitation does not show',
() => {
    const rec = record();
    new SentInvitationsPresenter([{
        id: 'inv-expired',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        expiresAt: '2020-01-01T00:00:00.000000Z',
        state: 'pending' as const,
        inviteeEmail: 'riley.okafor@example.net',
        message: heldMessage('inv-expired'),
    }], 'pending').render(rec.container);
    const out = rec.html();
    assertMatch(out, /No pending invitations\./);
    assertNotMatch(out, /riley\.okafor@example\.net/);
    assertNotMatch(out, /data-invitation-action="revoke"/);
});

Deno.test('an absent invitee email renders the absence glyph',
() => {
    const rec = record();
    new SentInvitationsPresenter([{
        id: 'inv5',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'pending' as const,
        message: heldMessage('inv5'),
    }], 'pending').render(rec.container);
    assertMatch(rec.html(), /—/);
});

Deno.test('a declined sent invitation shows its badge'
    + ' and no Revoke', () => {
    const rec = record();
    new SentInvitationsPresenter([{
        id: 'inv-declined',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'declined' as const,
        message: heldMessage('inv-declined'),
    }], 'declined').render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-invitation-id="inv-declined"/);
    assertMatch(out, /—/);
    assertMatch(out, /Declined/);
    assertNotMatch(out,
        /data-invitation-action="revoke"/);
    assertNotMatch(out, /data-invitation-action="resend"/);
    assertNotMatch(out, /data-delivery=/);
});

Deno.test('a revoked sent invitation shows its badge'
    + ' and no Revoke', () => {
    const rec = record();
    new SentInvitationsPresenter([{
        id: 'inv-revoked',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        state: 'revoked' as const,
        message: heldMessage('inv-revoked'),
    }], 'revoked').render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-invitation-id="inv-revoked"/);
    assertMatch(out, /—/);
    assertMatch(out, /Revoked/);
    assertNotMatch(out,
        /data-invitation-action="revoke"/);
    assertNotMatch(out, /data-invitation-action="resend"/);
    assertNotMatch(out, /data-delivery=/);
});

Deno.test('an empty sent list shows the empty state', () => {
    const rec = record();
    new SentInvitationsPresenter([], 'pending')
        .render(rec.container);
    assertMatch(rec.html(), /No pending invitations\./);
});

Deno.test('sent invitations sit in a card like the others',
() => {
    const rec = record();
    new SentInvitationsPresenter([], 'pending')
        .render(rec.container);
    const out = rec.html();
    assertMatch(out, /card card-hover p-6/);
    assertMatch(out, /font-display/);
    assertMatch(out, /<h3[\s\S]*Sent invitations/);
});

Deno.test('sent invitation filters are state badges', () => {
    const rec = record();
    new SentInvitationsPresenter([], 'pending')
        .render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-invitation-state="pending"/);
    assertMatch(out, /data-invitation-state="declined"/);
    assertMatch(out, /data-invitation-state="revoked"/);
    assertMatch(out, /badge-warning/);
    assertMatch(out, /badge-fixed-w/);
    assertMatch(out, /data-dimmed="false"/);
    assertMatch(out, /data-dimmed="true"/);
    assertNotMatch(out, /btn-secondary/);
});

Deno.test('an empty declined sent list names declined', () => {
    const rec = record();
    new SentInvitationsPresenter([], 'declined')
        .render(rec.container);
    assertMatch(rec.html(), /No declined invitations\./);
});

Deno.test('an empty revoked sent list names revoked', () => {
    const rec = record();
    new SentInvitationsPresenter([], 'revoked')
        .render(rec.container);
    assertMatch(rec.html(), /No revoked invitations\./);
});

const DELIVERED_AT = '2026-01-02T03:04:05.000000Z';

function pendingSent(
    latestDelivery: SentInvitation['latestDelivery'],
): SentInvitation {
    const row: SentInvitation = {
        id: 'inv-delivery',
        organizationId: 'BBjWJsjYIDkTRKIIPrzWRw',
        identityId: 'toccYYkLEABmlbpHJalgtQ',
        invitedAt: '2026-01-01T00:00:00.000000Z',
        expiresAt: '2099-12-31T00:00:00.000000Z',
        state: 'pending' as const,
        inviteeEmail: 'riley.okafor@example.net',
        message: heldMessage('inv-delivery'),
    };
    return latestDelivery === undefined
        ? row
        : { ...row, latestDelivery };
}

function deliveryLineOf(out: string): string {
    const line = /<p [^>]*data-delivery="([a-z]+)"[^>]*>([^<]*)<\/p>/
        .exec(out);
    if (line === null) throw new Error('no delivery line');
    return line[1] + ': ' + line[2];
}

// The latest delivery in the provider's words, its moment
// beside it; no event yet reads as not delivered.
const DELIVERY_LINES: readonly (readonly [
    SentInvitation['latestDelivery'], string,
])[] = [
    [
        { at: DELIVERED_AT, outcome: 'sent' },
        'sent: Sent · Jan 2, 2026, 3:04 AM',
    ],
    [
        { at: DELIVERED_AT, outcome: 'refused' },
        'refused: Refused by the mail provider · Jan 2, 2026,'
            + ' 3:04 AM',
    ],
    [
        { at: DELIVERED_AT, outcome: 'unreachable' },
        'unreachable: Could not reach the mail provider · Jan 2,'
            + ' 2026, 3:04 AM',
    ],
    [undefined, 'none: Not delivered'],
];

Deno.test('a pending sent invitation shows its latest delivery'
    + ' and Resend beside Revoke', () => {
    for (const [delivery, line] of DELIVERY_LINES) {
        const rec = record();
        new SentInvitationsPresenter(
            [pendingSent(delivery)], 'pending',
        ).render(rec.container);
        const out = rec.html();
        assertStrictEquals(deliveryLineOf(out), line);
        assertMatch(out, /data-invitation-action="resend"/);
        assertMatch(out, /data-invitation-action="revoke"/);
        assertStrictEquals(
            out.split('riley.okafor@example.net').length, 2,
        );
    }
});

Deno.test('the sent list can take focus', () => {
    const rec = record();
    new SentInvitationsPresenter([], 'pending')
        .render(rec.container);
    assertMatch(
        rec.html(), /id="sent-invitations-list"[^>]*tabindex="-1"/,
    );
});

const ORGANIZATION_LINK =
    /<a href="\.\.\/organization\/index\.html">Organization page<\/a>/;

Deno.test('the invite report says the delivery and, unless sent,'
    + ' where to resend', () => {
    const reports: readonly (readonly [
        SentInvitation['latestDelivery'], string,
    ])[] = [
        [{ at: DELIVERED_AT, outcome: 'sent' },
            'The invitation is sent.'],
        [{ at: DELIVERED_AT, outcome: 'refused' },
            'The invitation is refused by the mail provider.'],
        [{ at: DELIVERED_AT, outcome: 'unreachable' },
            'The invitation could not reach the mail provider.'],
        [undefined, 'The invitation is not delivered yet.'],
    ];
    for (const [delivery, sentence] of reports) {
        assertStrictEquals(
            invitationDeliverySentence(delivery), sentence,
        );
        const out = buildInviteReport(pendingSent(delivery))
            .toString();
        assertMatch(out, new RegExp(
            '^<p>' + sentence.replace(/\./g, '\\.'),
        ));
        if (delivery !== undefined && delivery.outcome === 'sent') {
            assertStrictEquals(out, '<p>' + sentence + '</p>');
        } else {
            assertMatch(out, / Resend it from the /);
            assertMatch(out, ORGANIZATION_LINK);
        }
        // The report names no address and no moment.
        assertNotMatch(out, /riley|2026/);
    }
    assertStrictEquals(
        buildInviteReport(undefined).toString(),
        '<p>The invitation is no longer pending.</p>',
    );
});

