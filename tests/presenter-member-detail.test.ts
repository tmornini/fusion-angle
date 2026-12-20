import {
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    HumanMember,
    AIMember,
    type MembershipEntity,
    type MembershipReadEntity,
    type MembershipProfile,
} from '../shared/types.ts';
import { responseMessage } from './fixtures/response-message.ts';
import {
    firstProviderModel,
    makeHumanMemberWithoutPii,
    makeServiceMember,
    makeUnaddressedHumanMember,
} from './member-fixtures.ts';
import { MEMBER_WITHOUT_PII_NAME } from
    '../client/members-union.ts';
import { DISPLAY_ABSENT } from '../web-app/app/format.ts';
import { buildPageUrl } from '../web-app/app/navigation.ts';
import {
    HumanMemberDetailPresenter,
    HumanMemberDetailEditPresenter,
    humanMemberDraftFromMember,
} from '../web-app/app/presenters/human-member-detail.ts';
import {
    seatRemovalOf, type SeatRemoval,
} from '../web-app/app/presenters/member-detail-chrome.ts';
import {
    AIMemberDetailPresenter,
    AIMemberDetailEditPresenter,
    aiMemberDraftFromMember,
} from '../web-app/app/presenters/ai-member-detail.ts';
import {
    ServiceMemberDetailPresenter,
} from '../web-app/app/presenters/service-member-detail.ts';

// None of the modules imported above reads localStorage
// (checked against the full product tree); window/document
// are stubbed because the presenters below walk a real DOM
// tree via renderShell/mutateSlot.
globalThis.window = {
    addEventListener: () => {},
} as unknown as Window & typeof globalThis;
// @ts-expect-error — Node global stub
globalThis.document = { addEventListener: () => {} };

// Recording stub: presenters write into a container
// via setHtml on the shell, then mutateSlot calls
// $required(selector, container).querySelector then
// setHtml on the slot. Capture every write so we
// can assert on the union.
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

const ENGINEER: MembershipProfile = {
    present: true,
    title: 'Engineer',
    department: 'Engineering',
    strengths: ['Leadership'],
};

function makeHumanMember() {
    return makeHumanMemberAt(
        'sarah@example.com', ENGINEER,
    );
}

function makeHumanMemberAt(
    email: string,
    profile: MembershipProfile,
) {
    return new HumanMember(
        {
            id: 'hw_1',
            type: 'human',
        },
        profile,
        {
            present: true,
            name: 'Sarah Chen',
            email,
            phone: '555-0100',
            bio: 'Builds things.',
        },
        responseMessage<MembershipReadEntity>({
            id: 'hw_1',
            organization_id: 'AjdvjuECVZEgZoFajaIEkg',
            identity_id: 'hw_1',
            type: 'member',
            state: 'accepted',
            at: '2026-01-01T00:00:00.000000Z',
            identity_kind: 'person',
        }),
    );
}

function makeAIMember() {
    return new AIMember(
        {
            id: 'ai_1',
            type: 'ai',
        },
        {
            id: 'ai_1',
            name: 'Claude Opus 4.8',
            description:
                'Long context, deep reasoning.',
            skill_focus:
                'Deep reasoning over long docs.',
            model: firstProviderModel().id,
        },
        responseMessage<MembershipEntity>({
            id: 'ai_1',
            organization_id: 'AjdvjuECVZEgZoFajaIEkg',
            identity_id: 'ai_1',
            type: 'member',
            state: 'accepted',
            at: '2026-01-01T00:00:00.000000Z',
        }),
    );
}

const REMOVABLE: SeatRemoval = {
    removable: true, isSelf: false, viewerIsOrganizationAdmin: true,
};

const PLAIN_CO_MEMBER: SeatRemoval = {
    removable: true, isSelf: false, viewerIsOrganizationAdmin: false,
};

Deno.test(
    'HumanMemberDetailPresenter renders the'
    + ' name, title, department, and'
    + ' personal-info card',
    () => {
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(
            makeHumanMember(), REMOVABLE,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /Sarah Chen/);
        assertMatch(out, /Engineer/);
        assertMatch(out, /Engineering/);
        assertMatch(out, /sarah@example\.com/);
        // Strengths card lists the seeded strength
        assertMatch(out, /Leadership/);
        // Edit affordance present in read mode
        assertMatch(
            out, /data-member-action="edit"/,
        );
        // No raw "Unknown" magic string anywhere
        assertStrictEquals(
            out.includes('Unknown'), false,
        );
        // No lifecycle state badge.
        assertStrictEquals(out.includes('Active'), false);
    },
);

Deno.test(
    'a member with no member PII reads Member without PII,'
    + ' read and edited',
    () => {
        const member = makeHumanMemberWithoutPii('hw_9');
        const read = makeRecordingContainer();
        new HumanMemberDetailPresenter(member, REMOVABLE)
            .renderShell(read.container);
        const edit = makeRecordingContainer();
        new HumanMemberDetailEditPresenter(
            member, humanMemberDraftFromMember(member),
        ).renderShell(edit.container);
        for (const out of [read.allHtml(), edit.allHtml()]) {
            assertStrictEquals(
                out.includes(MEMBER_WITHOUT_PII_NAME), true,
            );
            assertMatch(out, />\s*MwP\s*</);
        }
    },
);

Deno.test(
    'a member with no member PII draws the absence mark for'
    + ' Phone and Bio',
    () => {
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(
            makeHumanMemberWithoutPii('hw_9'), PLAIN_CO_MEMBER,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        for (const label of ['Phone', 'Bio']) {
            assertMatch(
                out,
                new RegExp(
                    label + '</p>\\s*<p[^>]*>\\s*'
                    + DISPLAY_ABSENT + '\\s*</p>',
                ),
            );
        }
    },
);

Deno.test(
    'a co-member\'s panel shows the absence mark where the'
    + ' seat holds no address',
    () => {
        const readModeOf = (member: HumanMember): string => {
            const rec = makeRecordingContainer();
            new HumanMemberDetailPresenter(member, PLAIN_CO_MEMBER)
                .renderShell(rec.container);
            return rec.allHtml();
        };
        const unaddressed = readModeOf(
            makeUnaddressedHumanMember('hw_8', 'Ann Lee'),
        );
        assertMatch(
            unaddressed,
            new RegExp(
                'Email</p>\\s*<p[^>]*>\\s*'
                + DISPLAY_ABSENT + '\\s*</p>',
            ),
        );
        assertStrictEquals(
            unaddressed.includes('@example.com'), false,
        );
    },
);

function titleSectionOf(
    profile: MembershipProfile,
): string {
    const rec = makeRecordingContainer();
    new HumanMemberDetailPresenter(
        makeHumanMemberAt('sarah@example.com', profile),
        REMOVABLE,
    ).renderShell(rec.container);
    return rec.allHtml();
}

Deno.test(
    'a member with no title and no department shows'
    + ' no line for them',
    () => {
        for (const profile of [
            { present: false } as const,
            {
                present: true, title: '', department: '',
                strengths: [],
            } as const,
        ]) {
            const out = titleSectionOf(profile);
            assertStrictEquals(out.includes('•'), false);
            assertStrictEquals(
                /<p class="text-sm text-muted">\s*<\/p>/
                    .test(out),
                false,
            );
        }
    },
);

Deno.test(
    'one of the two shows alone',
    () => {
        const out = titleSectionOf({
            present: true, title: 'Engineer',
            department: '', strengths: [],
        });
        assertMatch(
            out,
            /<p class="text-sm text-muted">\s*Engineer\s*<\/p>/,
        );
        assertStrictEquals(out.includes('•'), false);
    },
);

Deno.test(
    'a department with no title shows alone',
    () => {
        const out = titleSectionOf({
            present: true, title: '',
            department: 'Engineering', strengths: [],
        });
        assertMatch(
            out,
            /<p class="text-sm text-muted">\s*Engineering\s*<\/p>/,
        );
        assertStrictEquals(out.includes('•'), false);
    },
);

Deno.test(
    'AIMemberDetailPresenter renders the model'
    + ' name, provider, and skill focus',
    () => {
        const rec = makeRecordingContainer();
        new AIMemberDetailPresenter(
            makeAIMember(), REMOVABLE,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        const model = firstProviderModel();
        assertMatch(out, new RegExp(model.name));
        assertMatch(
            out, new RegExp(model.provider),
        );
        assertMatch(
            out,
            /Deep reasoning over long docs\./,
        );
        // No auth-token affordance remains.
        assertStrictEquals(
            out.includes('Auth Token'), false,
        );
        // No lifecycle state badge.
        assertStrictEquals(out.includes('Active'), false);
    },
);

Deno.test(
    'HumanMemberDetailEditPresenter renders no'
    + ' State select',
    () => {
        const rec = makeRecordingContainer();
        const member = makeHumanMember();
        new HumanMemberDetailEditPresenter(
            member,
            humanMemberDraftFromMember(member),
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertStrictEquals(
            out.includes('id="member-state"'),
            false,
        );
        assertStrictEquals(
            out.includes('data-member-field="state"'),
            false,
        );
        assertStrictEquals(out.includes('Active'), false);
        assertMatch(
            out, /data-member-action="save"/,
        );
    },
);

Deno.test(
    'AIMemberDetailEditPresenter renders no State'
    + ' select',
    () => {
        const rec = makeRecordingContainer();
        const member = makeAIMember();
        new AIMemberDetailEditPresenter(
            member,
            aiMemberDraftFromMember(member),
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertStrictEquals(
            out.includes('id="ai-state"'), false,
        );
        assertStrictEquals(
            out.includes('data-member-field="state"'),
            false,
        );
        assertStrictEquals(
            /value="active"[\s\S]*?selected/.test(
                out,
            ),
            false,
        );
        // Save affordance present in edit mode.
        assertMatch(
            out, /data-member-action="save"/,
        );
        // Model select with optgroups and the
        // current model pre-selected.
        assertMatch(out, /id="ai-model"/);
        assertMatch(out, /<optgroup/);
        assertMatch(
            out,
            new RegExp(
                'value="'
                + firstProviderModel().id
                + '"[\\s\\S]*?selected',
            ),
        );
    },
);

// The reading mode shows the address as escaped text, and
// the Edit form's Email input holds it escaped in `value`.
const MARKUP_ADDRESS = '<b>"sarah"</b>&\'@example.com';
const ESCAPED_ADDRESS =
    '&lt;b&gt;&quot;sarah&quot;&lt;/b&gt;&amp;&#39;@example.com';

Deno.test(
    'the edit form\'s Email is an input holding the member\'s'
    + ' address',
    () => {
        const rec = makeRecordingContainer();
        const member = makeHumanMemberAt(MARKUP_ADDRESS, ENGINEER);
        new HumanMemberDetailEditPresenter(
            member, humanMemberDraftFromMember(member),
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(
            out,
            new RegExp(
                '<input class="input"\\s+id="member-email"'
                + '\\s+type="email"'
                + '\\s+data-member-field="email"'
                + '\\s+value="'
                + ESCAPED_ADDRESS.replaceAll('.', '\\.') + '" />',
            ),
        );
        assertStrictEquals(out.includes(MARKUP_ADDRESS), false);
        assertNotMatch(out, /Email<\/p>/);
    },
);

Deno.test(
    'the member address renders as escaped text when reading',
    () => {
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(
            makeHumanMemberAt(MARKUP_ADDRESS, ENGINEER), REMOVABLE,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertStrictEquals(out.includes(ESCAPED_ADDRESS), true);
        assertStrictEquals(out.includes(MARKUP_ADDRESS), false);
        assertStrictEquals(
            out.includes('data-member-field="email"'), false,
        );
        assertStrictEquals(out.includes('type="email"'), false);
    },
);

Deno.test(
    'a removable seat renders Remove and its confirm dialog',
    () => {
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(
            makeHumanMember(), REMOVABLE,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /id="member-remove-btn"/);
        assertMatch(out, /data-dialog-open="confirm-remove"/);
        assertMatch(out, /id="confirm-remove-dialog"/);
        assertMatch(out, /role="alertdialog"/);
        assertMatch(out, /data-member-action="confirm-remove"/);
        assertMatch(out, /data-dialog-cancel="confirm-remove"/);
        assertMatch(out, /next token refresh/);
        assertMatch(out, /Their access/);
    },
);

Deno.test(
    'AI member detail links its identity and offers Remove',
    () => {
        const rec = makeRecordingContainer();
        new AIMemberDetailPresenter(
            makeAIMember(), REMOVABLE,
        ).renderShell(rec.container);
        const out = rec.allHtml();
        assertStrictEquals(
            out.includes(
                'href="' + buildPageUrl(
                    'identities', { id: 'ai_1' },
                ) + '"',
            ),
            true,
        );
        assertMatch(out, /data-dialog-open="confirm-remove"/);
        assertMatch(out, /id="member-edit-btn"/);
    },
);

Deno.test('Remove speaks to the viewer on their own seat', () => {
    const viewOf = (isSelf: boolean): string => {
        const rec = makeRecordingContainer();
        new HumanMemberDetailPresenter(makeHumanMember(), {
            removable: true, isSelf,
            viewerIsOrganizationAdmin: true,
        }).renderShell(rec.container);
        return rec.allHtml();
    };
    const titled = (words: string): RegExp => new RegExp(
        'id="confirm-remove-title"\\s+class="dialog-title">\\s*'
        + words + '\\s*</h3>',
    );
    const own = viewOf(true);
    assertMatch(own, titled('Remove yourself\\?'));
    assertStrictEquals(
        own.includes(
            'You lose access to this organization at your next token'
            + ' refresh.',
        ),
        true,
    );
    assertStrictEquals(own.includes('Remove this member?'), false);
    assertStrictEquals(own.includes('Their access'), false);
    const theirs = viewOf(false);
    assertMatch(theirs, titled('Remove this member\\?'));
    assertStrictEquals(
        theirs.includes(
            'Their access to this organization ends at their next token'
            + ' refresh.',
        ),
        true,
    );
    assertStrictEquals(theirs.includes('Remove yourself?'), false);
    assertStrictEquals(theirs.includes('You lose access'), false);
});

Deno.test('the last admin seat offers no Remove', () => {
    const rec = makeRecordingContainer();
    new HumanMemberDetailPresenter(
        makeHumanMember(),
        {
            removable: false, isSelf: true,
            viewerIsOrganizationAdmin: true,
        },
    ).renderShell(rec.container);
    const out = rec.allHtml();
    for (const control of [
        'id="member-remove-btn"',
        'data-dialog-open="confirm-remove"',
        'id="confirm-remove-dialog"',
        'data-member-action="confirm-remove"',
    ]) {
        assertStrictEquals(out.includes(control), false);
    }
    // The last organization admin may remove their seat's
    // details, not the seat.
    assertStrictEquals(
        out.includes('id="member-remove-details-btn"'), true,
    );
    assertMatch(out, /data-member-action="edit"/);
});

Deno.test(
    'an organization admin is offered Remove details on a member'
    + ' whose member PII stands, and no one else is',
    () => {
        const humanOut = (
            member: HumanMember, removal: SeatRemoval,
        ): string => {
            const rec = makeRecordingContainer();
            new HumanMemberDetailPresenter(member, removal)
                .renderShell(rec.container);
            return rec.allHtml();
        };
        const offered = humanOut(makeHumanMember(), REMOVABLE);
        assertMatch(offered, /id="member-remove-details-btn"/);
        assertMatch(
            offered, /data-dialog-open="confirm-remove-details"/,
        );
        assertMatch(offered, /id="confirm-remove-details-dialog"/);
        assertMatch(
            offered,
            /data-dialog-cancel="confirm-remove-details"/,
        );
        assertMatch(
            offered,
            /class="dialog-title">\s*Remove this member's details\?/,
        );
        assertStrictEquals(
            offered.includes(
                'Their name, email, phone, and bio are removed'
                + ' from this organization. Their membership and'
                + ' their own account stay.',
            ),
            true,
        );
        assertMatch(
            offered,
            new RegExp(
                'data-member-action="confirm-remove-details">'
                + '\\s*Remove details\\s*<',
            ),
        );
        const notOffered = [
            humanOut(makeHumanMember(), PLAIN_CO_MEMBER),
            humanOut(makeHumanMember(), {
                removable: true, isSelf: true,
                viewerIsOrganizationAdmin: false,
            }),
            humanOut(makeHumanMemberWithoutPii('hw_9'), REMOVABLE),
            ...[
                new AIMemberDetailPresenter(makeAIMember(), REMOVABLE),
                new ServiceMemberDetailPresenter(
                    makeServiceMember('svc_1', 'CI bot'), REMOVABLE,
                ),
            ].map(presenter => {
                const rec = makeRecordingContainer();
                presenter.renderShell(rec.container);
                return rec.allHtml();
            }),
        ];
        for (const out of notOffered) {
            assertStrictEquals(
                out.includes('confirm-remove-details'), false,
            );
            assertStrictEquals(
                out.includes('member-remove-details-btn'), false,
            );
        }
    },
);

Deno.test(
    'Remove details speaks to an organization admin on their own'
    + ' seat',
    () => {
        const viewOf = (isSelf: boolean): string => {
            const rec = makeRecordingContainer();
            new HumanMemberDetailPresenter(makeHumanMember(), {
                removable: true, isSelf,
                viewerIsOrganizationAdmin: true,
            }).renderShell(rec.container);
            return rec.allHtml();
        };
        const own = viewOf(true);
        assertMatch(own, /class="dialog-title">\s*Remove your details\?/);
        assertStrictEquals(
            own.includes(
                'Your name, email, phone, and bio are removed from'
                + ' this organization. Your membership and your own'
                + ' account stay.',
            ),
            true,
        );
        assertStrictEquals(
            own.includes('Remove this member\'s details?'), false,
        );
        assertStrictEquals(own.includes('Their name'), false);
        const theirs = viewOf(false);
        assertMatch(
            theirs,
            /class="dialog-title">\s*Remove this member's details\?/,
        );
        assertStrictEquals(
            theirs.includes(
                'Their name, email, phone, and bio are removed from'
                + ' this organization. Their membership and their own'
                + ' account stay.',
            ),
            true,
        );
        assertStrictEquals(theirs.includes('Remove your details?'), false);
        assertStrictEquals(theirs.includes('Your name'), false);
    },
);

Deno.test(
    'a plain member\'s panel offers no Edit and no Remove;'
    + ' an organization admin\'s offers both',
    () => {
        const readModesOf = (removal: SeatRemoval): string[] => [
            new HumanMemberDetailPresenter(
                makeHumanMember(), removal,
            ),
            new AIMemberDetailPresenter(makeAIMember(), removal),
            new ServiceMemberDetailPresenter(
                makeServiceMember('svc_1', 'CI bot'), removal,
            ),
        ].map(presenter => {
            const rec = makeRecordingContainer();
            presenter.renderShell(rec.container);
            return rec.allHtml();
        });
        for (const plainViewer of [
            {
                removable: true, isSelf: false,
                viewerIsOrganizationAdmin: false,
            },
            {
                removable: true, isSelf: true,
                viewerIsOrganizationAdmin: false,
            },
        ]) {
            for (const out of readModesOf(plainViewer)) {
                for (const control of [
                    'member-edit-btn',
                    'member-remove-btn',
                    'confirm-remove',
                ]) {
                    assertStrictEquals(
                        out.includes(control), false,
                    );
                }
            }
        }
        for (const out of readModesOf({
            removable: true, isSelf: false,
            viewerIsOrganizationAdmin: true,
        })) {
            assertMatch(out, /id="member-edit-btn"/);
            assertMatch(out, /id="member-remove-btn"/);
        }
    },
);

Deno.test(
    'every reader\'s panel draws a member\'s Phone and Bio',
    () => {
        const readModeOf = (removal: SeatRemoval): string => {
            const rec = makeRecordingContainer();
            new HumanMemberDetailPresenter(
                makeHumanMember(), removal,
            ).renderShell(rec.container);
            return rec.allHtml();
        };
        for (const reader of [
            PLAIN_CO_MEMBER,
            {
                removable: true, isSelf: true,
                viewerIsOrganizationAdmin: false,
            },
            {
                removable: true, isSelf: false,
                viewerIsOrganizationAdmin: true,
            },
        ]) {
            const out = readModeOf(reader);
            assertMatch(out, /Phone<\/p>/);
            assertMatch(out, /555-0100/);
            assertMatch(out, />Bio<\/p>/);
            assertMatch(out, /Builds things\./);
            assertMatch(out, /sarah@example\.com/);
        }
    },
);

Deno.test('seatRemovalOf mirrors the last-admin guard', () => {
    assertEquals(
        seatRemovalOf(['a'], 'a', 'b', true),
        {
            removable: false, isSelf: false,
            viewerIsOrganizationAdmin: true,
        },
    );
    assertEquals(
        seatRemovalOf(['a', 'b'], 'a', 'a', true),
        {
            removable: true, isSelf: true,
            viewerIsOrganizationAdmin: true,
        },
    );
    assertEquals(
        seatRemovalOf(['a'], 'b', 'b', false),
        {
            removable: true, isSelf: true,
            viewerIsOrganizationAdmin: false,
        },
    );
    assertEquals(
        seatRemovalOf([], 'b', 'a', false),
        {
            removable: true, isSelf: false,
            viewerIsOrganizationAdmin: false,
        },
    );
});

Deno.test(
    'the human member panel draws two cards, read and edited',
    () => {
        const member = makeHumanMember();
        const read = makeRecordingContainer();
        new HumanMemberDetailPresenter(
            member,
            {
                removable: false, isSelf: false,
                viewerIsOrganizationAdmin: true,
            },
        ).renderShell(read.container);
        const edit = makeRecordingContainer();
        new HumanMemberDetailEditPresenter(
            member, humanMemberDraftFromMember(member),
        ).renderShell(edit.container);
        // A dialog's title is no card's heading; the edit view
        // draws none.
        const readPanel = read.allHtml().replace(
            /<dialog[\s\S]*?<\/dialog>/g, '',
        );
        for (const out of [readPanel, edit.allHtml()]) {
            const headings = [
                ...out.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g),
            ].map(match =>
                match[1]!.replace(/<[^>]*>/g, '').trim(),
            );
            assertEquals(
                headings, ['Personal Information', 'Strengths'],
            );
        }
    },
);
