import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    makeHumanMember, makeAIMember,
} from './member-fixtures.ts';
import {
    reduceProfileSave, reduceRefresh, reduceSave,
    humanMemberPiiPatchIfDirty, isAbsentMember,
} from '../web-app/members/detail.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
    HTTP_FORBIDDEN,
} from '../shared/http-errors.ts';
import {
    HumanMember,
    type IdentityPiiEntity,
    type MembershipEntity,
    type MembershipProfileEntity,
} from '../shared/types.ts';
import { responseMessage } from './fixtures/response-message.ts';
import {
    HumanMemberDetailPresenter,
} from '../web-app/app/presenters/human-member-detail.ts';
import {
    type SeatRemoval,
} from '../web-app/app/presenters/member-detail-chrome.ts';

// None of these four modules reads localStorage (checked
// against the full product tree); window/document are
// stubbed because HumanMemberDetailPresenter walks a real
// DOM tree via renderShell/mutateSlot.
globalThis.window = {
    addEventListener: () => {},
} as unknown as Window & typeof globalThis;
// @ts-expect-error — Node global stub
globalThis.document = { addEventListener: () => {} };

const REMOVABLE: SeatRemoval = {
    removable: true, isSelf: false,
};

const HUMAN_DRAFT = {
    name: 'Sarah-edited Chen',
    email: 'sarah@example.com',
    title: 'Engineer',
    department: 'Engineering',
    phone: '555-0100',
    bio: 'Builds things.',
    strengths: ['Leadership'],
};

Deno.test(
    'editing state is preserved when fresh data'
    + ' arrives (sibling member mutated)',
    () => {
        const current = {
            kind: 'editing' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
            draft: HUMAN_DRAFT,
        };
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
        };
        const next = reduceRefresh(current, fresh);
        // Same reference: the draft is sacred.
        assertStrictEquals(next, current);
    },
);

Deno.test(
    'reading + fresh human → reading human',
    () => {
        const current = {
            kind: 'reading' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
        };
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
        };
        const next = reduceRefresh(current, fresh);
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'human');
        assertStrictEquals(next.member, fresh.member);
    },
);

Deno.test(
    'the human state keeps profileLatch through refresh and'
    + ' save',
    () => {
        const latch = [
            responseMessage<MembershipProfileEntity>({
                id: 'AjdvjuECVZEgZoFajaIEkg:hw_1',
                title: 'Engineer',
                department: 'Engineering',
                strengths: [],
                team_dimensions: {},
            }),
        ] as const;
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: latch,
        };
        const saved = reduceSave(fresh);
        const refreshed = reduceRefresh({
            kind: 'reading',
            variant: 'human',
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates',
        }, fresh);
        assertStrictEquals(
            saved.variant === 'human' && saved.profileLatch,
            latch,
        );
        assertStrictEquals(
            refreshed.variant === 'human'
                && refreshed.profileLatch,
            latch,
        );
    },
);

const SAVED_PROFILE = {
    title: 'Lead',
    department: 'Product',
    strengths: ['Leadership'],
    team_dimensions: { focus: 4 },
};

function savedProfileMessage(): HttpMessage<MembershipProfileEntity> {
    return responseMessage<MembershipProfileEntity>({
        id: 'AjdvjuECVZEgZoFajaIEkg:hw_1', ...SAVED_PROFILE,
    });
}

Deno.test(
    'a landed profile save advances the latch and the held'
    + ' profile and keeps the draft',
    () => {
        const member = makeHumanMember('hw_1', 'Sarah Chen');
        const current = {
            kind: 'editing' as const,
            variant: 'human' as const,
            member,
            profileLatch: 'creates' as const,
            draft: HUMAN_DRAFT,
        };
        const saved = savedProfileMessage();
        const next = reduceProfileSave(current, saved);
        assert(next.kind === 'editing' && next.variant === 'human');
        assertEquals(next.profileLatch.length, 1);
        assertStrictEquals(next.profileLatch[0], saved);
        assertEquals(
            next.member.profile(),
            { present: true, ...SAVED_PROFILE },
        );
        assertStrictEquals(next.draft, HUMAN_DRAFT);
        assertStrictEquals(next.member.idForLink(), 'hw_1');
        assertStrictEquals(next.member.pii(), member.pii());
        assertStrictEquals(
            next.member.membership, member.membership,
        );
    },
);

Deno.test(
    'a landed profile save reaches a page that left edit mode',
    () => {
        const member = makeHumanMember('hw_1', 'Sarah Chen');
        const saved = savedProfileMessage();
        const next = reduceProfileSave({
            kind: 'reading',
            variant: 'human',
            member,
            profileLatch: 'creates',
        }, saved);
        assert(next.kind === 'reading' && next.variant === 'human');
        assertStrictEquals(next.profileLatch[0], saved);
        assertEquals(
            next.member.profile(),
            { present: true, ...SAVED_PROFILE },
        );
        assertStrictEquals(next.member.pii(), member.pii());
    },
);

Deno.test(
    'a landed profile save leaves a member of another kind',
    () => {
        const current = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: makeAIMember('ai_1', 'Claude Opus'),
        };
        assertStrictEquals(
            reduceProfileSave(current, savedProfileMessage()),
            current,
        );
    },
);

Deno.test(
    'reading + fresh AI → reading AI',
    () => {
        const current = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: makeAIMember('ai_1', 'Claude Opus'),
        };
        const fresh = makeAIMember('ai_1', 'Claude Opus');
        const next = reduceRefresh(current, fresh);
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'ai');
        assertStrictEquals(next.member, fresh);
    },
);

Deno.test(
    'reading + fresh null → current preserved'
    + ' (member vanished mid-session)',
    () => {
        const current = {
            kind: 'reading' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
        };
        const next = reduceRefresh(current, null);
        assertStrictEquals(next, current);
    },
);

Deno.test(
    'editing + fresh null → editing preserved',
    () => {
        const current = {
            kind: 'editing' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
            draft: HUMAN_DRAFT,
        };
        const next = reduceRefresh(current, null);
        assertStrictEquals(next, current);
    },
);

Deno.test(
    'reading human + fresh AI follows fresh.kind',
    () => {
        const current = {
            kind: 'reading' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
        };
        const fresh = makeAIMember('ai_1', 'Claude Opus');
        const next = reduceRefresh(current, fresh);
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'ai');
        assertStrictEquals(next.member, fresh);
    },
);

// ── humanMemberPiiPatchIfDirty (Phase 10 Task 2, delta 4): the
// detail save's dirty check — a detail-only save must omit the
// PUT identities/:id/pii second hop.

const ORIGINAL_PII_FIELDS = {
    name: 'Sarah Chen',
    email: 'sarah@example.com',
    phone: '555-0100',
    bio: 'Builds things.',
};

const ORIGINAL_PII = {
    deleted: false as const,
    ...ORIGINAL_PII_FIELDS,
    message: responseMessage<IdentityPiiEntity>({
        id: 'hw_1', ...ORIGINAL_PII_FIELDS,
    }),
};

Deno.test(
    'an unchanged draft returns undefined — a detail-only save'
    + ' omits the PUT identities/:id/pii call',
    () => {
        const patch = humanMemberPiiPatchIfDirty(
            {
                name: ORIGINAL_PII.name,
                phone: ORIGINAL_PII.phone,
                bio: ORIGINAL_PII.bio,
            },
            ORIGINAL_PII,
        );
        assertStrictEquals(patch, undefined);
    },
);

// The address is frozen, so the patch names none:
// putHumanMember sends back the held one.
Deno.test(
    'a changed field returns the three editable fields and'
    + ' no address',
    () => {
        const patch = humanMemberPiiPatchIfDirty(
            {
                name: 'Sarah C. Chen',
                phone: ORIGINAL_PII.phone,
                bio: ORIGINAL_PII.bio,
            },
            ORIGINAL_PII,
        );
        assertEquals(patch, {
            name: 'Sarah C. Chen',
            phone: ORIGINAL_PII.phone,
            bio: ORIGINAL_PII.bio,
        });
    },
);

Deno.test(
    'a deleted original baselines against blank fields — an'
    + ' untouched deleted member never fires a spurious PUT',
    () => {
        const patch = humanMemberPiiPatchIfDirty(
            { name: '', phone: '', bio: '' },
            { deleted: true },
        );
        assertStrictEquals(patch, undefined);
    },
);

Deno.test(
    'a deleted original with a newly entered name IS dirty',
    () => {
        const patch = humanMemberPiiPatchIfDirty(
            { name: 'New Name', phone: '', bio: '' },
            { deleted: true },
        );
        assertEquals(patch, {
            name: 'New Name', phone: '', bio: '',
        });
    },
);

function makeRecordingContainer(): {
    container: HTMLElement;
    allHtml: () => string;
} {
    let shell = '';
    const slots = new Map<string, { html: string }>();
    const makeSlot = (key: string) => {
        let slot = slots.get(key);
        if (!slot) {
            slot = { html: '' };
            slots.set(key, slot);
        }
        const ref = slot;
        return {
            set innerHTML(v: string) {
                ref.html = v;
            },
            get innerHTML(): string {
                return ref.html;
            },
            querySelector(_sel: string) {
                return null;
            },
        };
    };
    const container = {
        set innerHTML(v: string) {
            shell = v;
        },
        get innerHTML(): string {
            return shell;
        },
        querySelector(sel: string) {
            return makeSlot(sel);
        },
    };
    return {
        container: container as unknown as HTMLElement,
        allHtml: () =>
            shell
            + [...slots.values()]
                .map(s => s.html)
                .join(''),
    };
}

Deno.test(
    'reduceSave lands in read mode painting the fresh member',
    () => {
        const fresh = new HumanMember(
            { id: 'hw_1', type: 'human' },
            {
                present: true,
                title: 'Engineer',
                department: 'Engineering',
                strengths: ['Agile Methods'],
                team_dimensions: {},
            },
            {
                deleted: false,
                name: 'Sarah Chen',
                email: 'sarah@example.com',
                phone: '555-0199',
                bio: 'Ships things.',
                message: responseMessage<IdentityPiiEntity>({
                    id: 'hw_1',
                    name: 'Sarah Chen',
                    email: 'sarah@example.com',
                    phone: '555-0199',
                    bio: 'Ships things.',
                }),
            },
            responseMessage<MembershipEntity>({
                id: 'hw_1',
                organization_id: 'AjdvjuECVZEgZoFajaIEkg',
                identity_id: 'hw_1',
                type: 'member',
                state: 'accepted',
                at: '2026-01-01T00:00:00.000000Z',
            }),
        );
        const next = reduceSave({
            member: fresh, profileLatch: 'creates',
        });
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'human');
        assertStrictEquals(next.member, fresh);
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(fresh, REMOVABLE)
            .renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /555-0199/);
        assertMatch(out, /Ships things\./);
        assertMatch(out, /Agile Methods/);
        assertNotMatch(out, /Builds things\./);
        assertMatch(out, /data-member-action="edit"/);
        assertNotMatch(
            out, /data-member-action="save"/,
        );
    },
);

Deno.test(
    'a missing member is absent',
    () => {
        assertStrictEquals(
            isAbsentMember(
                new RequestError(
                    'Not found',
                    HTTP_NOT_FOUND,
                    responseMessage(
                        { error: 'Not found' }, {}, HTTP_NOT_FOUND,
                    ),
                ),
            ),
            true,
        );
    },
);

Deno.test(
    'a removed membership is absent, as a missing member is',
    () => {
        assertStrictEquals(isAbsentMember(null), true);
    },
);

Deno.test(
    'a forbidden read is a fault, never absence',
    () => {
        assertStrictEquals(
            isAbsentMember(
                new RequestError(
                    'Forbidden',
                    HTTP_FORBIDDEN,
                    responseMessage(
                        { error: 'Forbidden' }, {}, HTTP_FORBIDDEN,
                    ),
                ),
            ),
            false,
        );
    },
);
