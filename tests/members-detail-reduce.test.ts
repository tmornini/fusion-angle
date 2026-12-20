import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    makeHumanMember,
    makeAIMemberDetail, makeServiceMemberDetail,
    firstProviderModel,
} from './member-fixtures.ts';
import {
    reduceAIMemberSave, reduceMemberPiiSave, reduceProfileSave,
    reduceRefresh, reduceSave, reduceServiceMemberSave,
    isAbsentMember,
    loadMemberDetail,
} from '../web-app/members/member-panel.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
    HTTP_FORBIDDEN,
} from '../shared/http-errors.ts';
import {
    HumanMember,
    type AIAgentEntity,
    type MemberPiiBody,
    type MembershipReadEntity,
    type MembershipProfileEntity,
    type ServiceEntity,
} from '../shared/types.ts';
import { adminContext } from './context-fixtures.ts';
import { recordedContext } from './in-page-facade.ts';
import { organizationToken } from './token-fixtures.ts';
import {
    seedAIMember, seedHumanMember,
} from './member-fixtures.ts';
import {
    postServiceMemberCreation,
} from '../client/service-members.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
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
    removable: true, isSelf: false, viewerIsOrganizationAdmin: true,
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
            piiLatch: 'creates' as const,
            draft: HUMAN_DRAFT,
        };
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
            piiLatch: 'creates' as const,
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
            piiLatch: 'creates' as const,
        };
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
            piiLatch: 'creates' as const,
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
            }),
        ] as const;
        const fresh = {
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: latch,
            piiLatch: 'creates' as const,
        };
        const saved = reduceSave(fresh);
        const refreshed = reduceRefresh({
            kind: 'reading',
            variant: 'human',
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates',
            piiLatch: 'creates',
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
            piiLatch: 'creates' as const,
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
            piiLatch: 'creates',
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
        const ai = makeAIMemberDetail('ai_1', 'Claude Opus');
        const current = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: ai.member,
            document: ai.document,
        };
        assertStrictEquals(
            reduceProfileSave(current, savedProfileMessage()),
            current,
        );
    },
);

const SAVED_MEMBER_PII: MemberPiiBody = {
    name: 'Sarah Saved',
    email: 'saved@example.com',
    phone: '555-0123',
    bio: 'Saved since.',
};

function savedMemberPiiMessage(): HttpMessage<MemberPiiBody> {
    return responseMessage<MemberPiiBody>(SAVED_MEMBER_PII);
}

Deno.test(
    'a member PII save holds the head it landed',
    () => {
        const member = makeHumanMember('hw_1', 'Sarah Chen');
        const profileLatch = [savedProfileMessage()] as const;
        const reading = {
            kind: 'reading' as const,
            variant: 'human' as const,
            member,
            profileLatch,
            piiLatch: 'creates' as const,
        };
        const editing = {
            ...reading, kind: 'editing' as const, draft: HUMAN_DRAFT,
        };
        const saved = savedMemberPiiMessage();
        for (const current of [reading, editing]) {
            const next = reduceMemberPiiSave(current, saved);
            assert(next.variant === 'human');
            assertStrictEquals(next.kind, current.kind);
            assert(next.piiLatch !== 'creates');
            assertEquals(next.piiLatch.length, 1);
            assertStrictEquals(next.piiLatch[0], saved);
            assertEquals(
                next.member.pii(),
                { present: true, ...SAVED_MEMBER_PII },
            );
            assertStrictEquals(next.member.idForLink(), 'hw_1');
            assertStrictEquals(
                next.member.profile(), member.profile(),
            );
            assertStrictEquals(
                next.member.membership, member.membership,
            );
            assertStrictEquals(next.profileLatch, profileLatch);
            if (current.kind === 'editing') {
                assert(next.kind === 'editing');
                assertStrictEquals(next.draft, HUMAN_DRAFT);
            }
        }
    },
);

const AI_DRAFT = {
    name: 'Claude Typed',
    description: 'Typed since the save',
    skillFocus: '',
    model: firstProviderModel().id,
};

const SERVICE_DRAFT = {
    name: 'CI bot typed',
    description: 'Typed since the save',
};

function savedAIMessage(): HttpMessage<AIAgentEntity> {
    return responseMessage<AIAgentEntity>({
        id: 'ai_1',
        name: 'Claude Saved',
        description: 'Saved',
        skill_focus: 'Review',
        model: firstProviderModel().id,
    });
}

function savedServiceMessage(): HttpMessage<ServiceEntity> {
    return responseMessage<ServiceEntity>({
        id: 'sv_1', name: 'CI bot saved', description: 'Saved',
    });
}

Deno.test(
    'a landed document save advances the held document and'
    + ' keeps the draft and the membership',
    () => {
        const ai = makeAIMemberDetail('ai_1', 'Claude Opus');
        const aiReading = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: ai.member,
            document: ai.document,
        };
        const aiEditing = {
            ...aiReading, kind: 'editing' as const, draft: AI_DRAFT,
        };
        const aiSaved = savedAIMessage();
        for (const current of [aiReading, aiEditing]) {
            const next = reduceAIMemberSave(current, aiSaved);
            assert(next.variant === 'ai');
            assertStrictEquals(next.document, aiSaved);
            assertStrictEquals(next.member.nameText(), 'Claude Saved');
            assertStrictEquals(
                next.member.membership, current.member.membership,
            );
            assertStrictEquals(next.kind, current.kind);
            if (current.kind === 'editing') {
                assert(next.kind === 'editing');
                assertStrictEquals(next.draft, current.draft);
            }
        }

        const service = makeServiceMemberDetail('sv_1', 'CI bot');
        const serviceReading = {
            kind: 'reading' as const,
            variant: 'service' as const,
            member: service.member,
            document: service.document,
        };
        const serviceEditing = {
            ...serviceReading,
            kind: 'editing' as const,
            draft: SERVICE_DRAFT,
        };
        const serviceSaved = savedServiceMessage();
        for (const current of [serviceReading, serviceEditing]) {
            const next = reduceServiceMemberSave(
                current, serviceSaved,
            );
            assert(next.variant === 'service');
            assertStrictEquals(next.document, serviceSaved);
            assertStrictEquals(next.member.nameText(), 'CI bot saved');
            assertStrictEquals(
                next.member.membership, current.member.membership,
            );
            assertStrictEquals(next.kind, current.kind);
            if (current.kind === 'editing') {
                assert(next.kind === 'editing');
                assertStrictEquals(next.draft, current.draft);
            }
        }

        const human = {
            kind: 'reading' as const,
            variant: 'human' as const,
            member: makeHumanMember('hw_1', 'Sarah Chen'),
            profileLatch: 'creates' as const,
            piiLatch: 'creates' as const,
        };
        assertStrictEquals(reduceAIMemberSave(human, aiSaved), human);
        assertStrictEquals(
            reduceServiceMemberSave(human, serviceSaved), human,
        );
        assertStrictEquals(
            reduceAIMemberSave(serviceReading, aiSaved),
            serviceReading,
        );
        assertStrictEquals(
            reduceServiceMemberSave(aiReading, serviceSaved),
            aiReading,
        );
    },
);

Deno.test(
    'the AI and service states keep their document through'
    + ' refresh and reload',
    () => {
        const heldAI = makeAIMemberDetail('ai_1', 'Claude Opus');
        const freshAI = makeAIMemberDetail('ai_1', 'Claude Opus');
        const reloadedAI = reduceSave(freshAI);
        assert(reloadedAI.variant === 'ai');
        assertStrictEquals(reloadedAI.document, freshAI.document);
        const readingAI = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: heldAI.member,
            document: heldAI.document,
        };
        const refreshedAI = reduceRefresh(readingAI, freshAI);
        assert(refreshedAI.variant === 'ai');
        assertStrictEquals(refreshedAI.document, freshAI.document);
        const editingAI = {
            ...readingAI, kind: 'editing' as const, draft: AI_DRAFT,
        };
        const keptAI = reduceRefresh(editingAI, freshAI);
        assertStrictEquals(keptAI, editingAI);
        assert(keptAI.variant === 'ai');
        assertStrictEquals(keptAI.document, heldAI.document);

        const heldService = makeServiceMemberDetail('sv_1', 'CI bot');
        const freshService = makeServiceMemberDetail('sv_1', 'CI bot');
        const reloadedService = reduceSave(freshService);
        assert(reloadedService.variant === 'service');
        assertStrictEquals(
            reloadedService.document, freshService.document,
        );
        const readingService = {
            kind: 'reading' as const,
            variant: 'service' as const,
            member: heldService.member,
            document: heldService.document,
        };
        const refreshedService = reduceRefresh(
            readingService, freshService,
        );
        assert(refreshedService.variant === 'service');
        assertStrictEquals(
            refreshedService.document, freshService.document,
        );
        const editingService = {
            ...readingService,
            kind: 'editing' as const,
            draft: SERVICE_DRAFT,
        };
        const keptService = reduceRefresh(
            editingService, freshService,
        );
        assertStrictEquals(keptService, editingService);
        assert(keptService.variant === 'service');
        assertStrictEquals(
            keptService.document, heldService.document,
        );
    },
);

Deno.test(
    'reading + fresh AI → reading AI',
    () => {
        const held = makeAIMemberDetail('ai_1', 'Claude Opus');
        const current = {
            kind: 'reading' as const,
            variant: 'ai' as const,
            member: held.member,
            document: held.document,
        };
        const fresh = makeAIMemberDetail('ai_1', 'Claude Opus');
        const next = reduceRefresh(current, fresh);
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'ai');
        assertStrictEquals(next.member, fresh.member);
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
            piiLatch: 'creates' as const,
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
            piiLatch: 'creates' as const,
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
            piiLatch: 'creates' as const,
        };
        const fresh = makeAIMemberDetail('ai_1', 'Claude Opus');
        const next = reduceRefresh(current, fresh);
        assertStrictEquals(next.kind, 'reading');
        assertStrictEquals(next.variant, 'ai');
        assertStrictEquals(next.member, fresh.member);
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
            },
            {
                present: true,
                name: 'Sarah Chen',
                email: 'sarah@example.com',
                phone: '555-0199',
                bio: 'Ships things.',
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
        const piiLatch = [savedMemberPiiMessage()] as const;
        const next = reduceSave({
            member: fresh, profileLatch: 'creates', piiLatch,
        });
        assertStrictEquals(next.kind, 'reading');
        assert(next.variant === 'human');
        assertStrictEquals(next.member, fresh);
        assertStrictEquals(next.piiLatch, piiLatch);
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

Deno.test('only a human reads the admin seats', async () => {
    const { db } = await adminContext();
    const humanId = generateIdentifier();
    const aiId = generateIdentifier();
    const serviceId = generateIdentifier();
    await seedHumanMember(db, humanId, 'Sarah Chen');
    await seedAIMember(db, aiId, 'Claude');
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    await postServiceMemberCreation(ctx, serviceId, {
        name: 'CI bot', description: 'Builds',
    });
    const seatsRead = () => sent.some((r) =>
        r.method === 'GET' && r.path.endsWith('/memberships/')
    );

    sent.length = 0;
    const human = await loadMemberDetail(ctx, humanId);
    assert(human !== null);
    assert(seatsRead());
    assertEquals(
        human.adminSeatIds, [ctx.identity.id],
    );

    for (const id of [aiId, serviceId]) {
        sent.length = 0;
        const other = await loadMemberDetail(ctx, id);
        assert(other !== null);
        assertEquals(seatsRead(), false);
        assertEquals(other.adminSeatIds, []);
    }

    sent.length = 0;
    assertStrictEquals(
        await loadMemberDetail(ctx, generateIdentifier()), null,
    );
    assertEquals(seatsRead(), false);
});
