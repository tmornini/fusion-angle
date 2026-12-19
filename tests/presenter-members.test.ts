import {
    assert,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    FormerMember,
    HumanMember,
    AIMember,
    type Member,
} from '../shared/types.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { formatDate } from
    '../web-app/app/format.ts';
import { buildPageUrl } from
    '../web-app/app/navigation.ts';
import {
    makeHumanMember,
    makeAIMember,
    makeServiceMember,
    makeRefusedHumanMember,
    makeUnaddressedHumanMember,
} from './member-fixtures.ts';
import { MEMBER_WITHOUT_PII_NAME } from
    '../client/members-union.ts';
import { DISPLAY_ABSENT } from '../web-app/app/format.ts';
import {
    ManagedMembersPresenter,
    buildInitialManagedMembersState,
    applyManagedMembersSearch,
    applyManagedMembersKind,
    type MemberSearch,
} from '../web-app/app/presenters/member.ts';

// presenters/member.ts never reads localStorage (checked
// against the full product tree); window/document are
// stubbed because ManagedMembersPresenter.render walks a
// real DOM element via addEventListener.

interface StubEl {
    captured: string;
    writes: number;
}

function makeStubEl(): StubEl {
    const state: StubEl = {
        captured: '', writes: 0,
    };
    Object.defineProperty(state, 'innerHTML', {
        set(value: string): void {
            state.captured = value;
            state.writes++;
        },
        get(): string {
            return state.captured;
        },
    });
    return state;
}

const g = globalThis as Record<string, unknown>;
g['window'] = {
    addEventListener: () => {},
};
g['document'] = {
    addEventListener: () => {},
};

function makeHuman(
    id: string,
    first: string,
    last: string = 'Smith',
): HumanMember {
    return makeHumanMember(id, `${first} ${last}`);
}

function makeAI(
    id: string,
    name: string,
): AIMember {
    return makeAIMember(id, name);
}

function htmlOf(
    members: Member[],
    currentId: string,
    transform: (s: ReturnType<
        typeof buildInitialManagedMembersState
    >) => ReturnType<
        typeof buildInitialManagedMembersState
    > = s => s,
): string {
    const state = transform(
        buildInitialManagedMembersState(
            members, currentId,
        ),
    );
    const el = makeStubEl();
    new ManagedMembersPresenter(state)
        .renderList(el as unknown as HTMLElement);
    return el.captured;
}

Deno.test(
    'ManagedMembersPresenter renders three sections'
    + ' with YOU above HUMANS above AIs',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
                makeAI('ai1', 'Claude'),
            ],
            'self',
        );
        const youIdx = html.indexOf('>You<');
        const humansIdx = html.indexOf('>Humans<');
        const aisIdx = html.indexOf('AIs');
        assert(
            youIdx >= 0,
            'YOU section must render',
        );
        assert(
            humansIdx > youIdx,
            'HUMANS must follow YOU',
        );
        assert(
            aisIdx > humansIdx,
            'AIs must follow HUMANS',
        );
    },
);

Deno.test(
    'a co-member whose PII read was refused reads by the'
    + ' roster\'s name and address',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeRefusedHumanMember('hw_9', 'Lisa Wang'),
            ],
            'self',
        );
        assertMatch(html, />Lisa Wang<\/a>/);
        assertMatch(html, />\s*LW\s*</);
        assert(!html.includes(MEMBER_WITHOUT_PII_NAME));
        assertMatch(html, /hw_9@example\.com/);
    },
);

Deno.test(
    'a co-member the roster joined no address to reads the'
    + ' absence mark',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeUnaddressedHumanMember('hw_8', 'Ann Lee'),
            ],
            'self',
        );
        assert(html.includes(DISPLAY_ABSENT));
    },
);

Deno.test(
    'a member with no title shows no badge',
    () => {
        const member = makeHuman('self', 'Demo');
        for (const profile of [
            { present: false } as const,
            {
                present: true, title: '', department: '',
                strengths: [],
            } as const,
        ]) {
            const bare = new HumanMember(
                { id: member.idForLink(), type: 'human' },
                profile,
                member.pii(), member.membership,
            );
            const html = htmlOf([bare], 'self');
            assert(html.includes('Demo'));
            assert(!html.includes('badge badge'));
        }
    },
);

Deno.test(
    'YOU section contains only the current member',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
            ],
            'self',
        );
        const youBlock = html.slice(
            html.indexOf('>You<'),
            html.indexOf('>Humans<'),
        );
        assert(
            youBlock.includes('Demo'),
            'YOU block must show self name',
        );
        assert(
            !youBlock.includes('Alice'),
            'YOU block must not show others',
        );
    },
);

Deno.test(
    'HUMANS section excludes the current member',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
            ],
            'self',
        );
        const humansBlock = html.slice(
            html.indexOf('>Humans<'),
        );
        assert(
            humansBlock.includes('Alice'),
            'HUMANS must include other humans',
        );
        const demoMatches = humansBlock
            .split('Demo').length - 1;
        assertStrictEquals(
            demoMatches, 0,
            'HUMANS must not include self',
        );
    },
);

Deno.test(
    'Self card carries data-self="true"',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
            ],
            'self',
        );
        assert(
            html.includes('data-self="true"'),
            'self card must mark itself',
        );
        const selfTrueMatches = html
            .split('data-self="true"').length - 1;
        assertStrictEquals(
            selfTrueMatches, 1,
            'only one row carries data-self="true"',
        );
    },
);

Deno.test(
    'kind=ai filter hides YOU and HUMANS',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
                makeAI('ai1', 'Claude'),
                makeServiceMember('svc1', 'CI bot'),
            ],
            'self',
            s => applyManagedMembersKind(s, 'ai'),
        );
        assert(
            !html.includes('>You<'),
            'YOU must be hidden under kind=ai',
        );
        assert(
            !html.includes('>Humans<'),
            'HUMANS must be hidden under kind=ai',
        );
        assert(
            html.includes('AIs'),
            'AIs must remain visible',
        );
        assert(
            html.includes('Claude'),
            'Claude row must render',
        );
        assert(
            !html.includes('>Services<'),
            'SERVICES must be hidden under kind=ai',
        );
    },
);

Deno.test(
    'kind=human filter hides AIs but keeps YOU',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeAI('ai1', 'Claude'),
                makeServiceMember('svc1', 'CI bot'),
            ],
            'self',
            s =>
                applyManagedMembersKind(s, 'human'),
        );
        assert(
            html.includes('>You<'),
            'YOU stays visible under kind=human',
        );
        assert(
            !html.includes('AIs'),
            'AIs hidden under kind=human',
        );
        assert(
            !html.includes('>Services<'),
            'SERVICES hidden under kind=human',
        );
    },
);

Deno.test(
    'kind=service filter shows only SERVICES',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman('xdaJyuuPyHfffCGLhqDrOQ', 'Alice'),
                makeAI('ai1', 'Claude'),
                makeServiceMember('svc1', 'CI bot'),
            ],
            'self',
            s => applyManagedMembersKind(s, 'service'),
        );
        assert(
            html.includes('>Services<'),
            'SERVICES must remain visible',
        );
        assert(
            html.includes('CI bot'),
            'CI bot row must render',
        );
        assert(
            !html.includes('>You<'),
            'YOU must be hidden under kind=service',
        );
        assert(
            !html.includes('>Humans<'),
            'HUMANS must be hidden under kind=service',
        );
        assert(
            !html.includes('AIs'),
            'AIs must be hidden under kind=service',
        );
    },
);

Deno.test(
    'ManagedMembersPresenter renders a SERVICES section'
    + ' below AIs',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeAI('ai1', 'Claude'),
                makeServiceMember('svc1', 'CI bot'),
            ],
            'self',
        );
        const aisIdx = html.indexOf('AIs');
        const servicesIdx = html.indexOf('>Services<');
        assert(aisIdx >= 0, 'AIs section must render');
        assert(
            aisIdx < servicesIdx,
            'SERVICES must follow AIs',
        );
        assert(
            html.slice(servicesIdx).includes(
                buildPageUrl('members', { id: 'svc1' }),
            ),
            'the service row links its member',
        );
    },
);

const ALICE = 'xdaJyuuPyHfffCGLhqDrOQ';
const BRUNO = 'ZtJq3nWkQe2vXyLmPaR8sA';

function matched(
    identityIds: readonly string[],
): MemberSearch {
    return { kind: 'matched', text: 'typed', identityIds };
}

Deno.test(
    'a matched search filters and orders all three'
    + ' sections',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Zelda'),
                makeHuman(ALICE, 'Alice'),
                makeHuman(BRUNO, 'Bruno'),
                makeAI('ai1', 'Marvin'),
                makeAI('ai2', 'Robbie'),
                makeAI('ai3', 'Hal'),
                makeServiceMember('svc1', 'CI bot'),
                makeServiceMember('svc2', 'Deploy bot'),
            ],
            'self',
            s =>
                applyManagedMembersSearch(
                    s,
                    matched([
                        'svc2', 'ai3', BRUNO,
                        ALICE, 'ai2',
                    ]),
                ),
        );
        assert(
            !html.includes('Zelda'),
            'self filtered out by search',
        );
        assert(
            html.includes('Alice'),
            'Alice remains under search',
        );
        assert(
            !html.includes('Marvin'),
            'Marvin filtered out by search',
        );
        assert(
            !html.includes('CI bot'),
            'an unmatched service is filtered out',
        );
        assert(
            html.indexOf('Bruno') < html.indexOf('Alice'),
            'humans keep the answer\'s order',
        );
        assert(
            html.indexOf('Hal') < html.indexOf('Robbie'),
            'AIs keep the answer\'s order',
        );
        assert(
            html.includes('Deploy bot'),
            'a matched service remains',
        );
        assert(
            html.indexOf('>Humans<') < html.indexOf('AIs')
            && html.indexOf('AIs')
                < html.indexOf('>Services<'),
            'the answer\'s order stays within sections',
        );
    },
);

Deno.test(
    'a matched search hides YOU when the caller is not'
    + ' matched',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman(ALICE, 'Alice'),
            ],
            'self',
            s => applyManagedMembersSearch(
                s, matched([ALICE]),
            ),
        );
        assert(!html.includes('>You<'), 'no YOU section');
        assert(!html.includes('Demo'), 'no caller row');
        assert(html.includes('>Humans<'));
        assert(html.includes('Alice'));
    },
);

Deno.test(
    'kind chips filter the matched answer',
    () => {
        const html = htmlOf(
            [
                makeHuman('self', 'Demo'),
                makeHuman(ALICE, 'Alice'),
                makeHuman(BRUNO, 'Bruno'),
                makeAI('ai1', 'Marvin'),
            ],
            'self',
            s => applyManagedMembersKind(
                applyManagedMembersSearch(
                    s, matched(['ai1', ALICE]),
                ),
                'human',
            ),
        );
        assert(html.includes('Alice'));
        assert(!html.includes('Bruno'));
        assert(!html.includes('Marvin'));
        assert(!html.includes('AIs'));
    },
);

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const LEAVER = 'toccYYkLEABmlbpHJalgtQ';
const OTHER_LEAVER = 'bwucHkonTVuOMXyaLxC21A';
const REMOVED_AT = '2026-03-15T18:04:05.000000Z';
const OTHER_REMOVED_AT = '2026-04-02T12:00:00.000000Z';

function makeFormer(
    identityId: string,
    at: string,
): FormerMember {
    return new FormerMember({
        id: membershipNameOf(STARK, identityId),
        organization_id: STARK,
        identity_id: identityId,
        type: 'member',
        state: 'removed',
        at,
    });
}

function formerHtml(
    members: Member[],
    membership: 'accepted' | 'removed',
    transform: (s: ReturnType<
        typeof buildInitialManagedMembersState
    >) => ReturnType<
        typeof buildInitialManagedMembersState
    > = s => s,
): string {
    return htmlOf(
        members,
        'self',
        s => ({
            ...transform(s),
            membership,
        }),
    );
}

Deno.test(
    'former members render one row each, the removal'
    + ' date, and no edit link',
    () => {
        const html = formerHtml(
            [
                makeHuman('self', 'Demo'),
                makeFormer(LEAVER, REMOVED_AT),
                makeFormer(OTHER_LEAVER, OTHER_REMOVED_AT),
            ],
            'removed',
        );
        assertStrictEquals(
            html.split('member-row-former').length - 1,
            2,
        );
        assertStrictEquals(
            html.split('Former member').length - 1,
            2,
        );
        assert(
            html.includes(formatDate(REMOVED_AT)),
            'the row shows the removal date',
        );
        assert(
            html.includes(formatDate(OTHER_REMOVED_AT)),
            'each removed membership keeps its own date',
        );
        assert(
            !html.includes('<a'),
            'a former row has no edit link',
        );
        assert(
            !html.includes('member-detail'),
            'a former row does not open member detail',
        );
        assert(
            !html.includes('data-member-id'),
            'a former row is not an editable member',
        );
        assert(
            !html.includes(LEAVER),
            'a former row does not show the identity id',
        );
        assert(
            !html.includes(OTHER_LEAVER),
            'a former row does not show the identity id',
        );
        assert(
            !html.includes('@'),
            'a former row invents no email',
        );
        assert(
            !html.includes('>You<'),
            'former members are not the YOU section',
        );
        assert(
            !html.includes('>Humans<'),
            'former members are not the HUMANS section',
        );
        assert(
            !html.includes('Demo'),
            'a live member is not a former row',
        );
    },
);

Deno.test(
    'a matched former list shows only matched rows',
    () => {
        const html = formerHtml(
            [
                makeHuman('self', 'Demo'),
                makeFormer(LEAVER, REMOVED_AT),
                makeFormer(OTHER_LEAVER, OTHER_REMOVED_AT),
            ],
            'removed',
            s => applyManagedMembersKind(
                applyManagedMembersSearch(
                    s, matched([OTHER_LEAVER]),
                ),
                'ai',
            ),
        );
        assertStrictEquals(
            html.split('member-row-former').length - 1,
            1,
        );
        assert(html.includes('Former member'));
        assert(html.includes(formatDate(OTHER_REMOVED_AT)));
        assert(!html.includes(formatDate(REMOVED_AT)));
        assert(!html.includes('>You<'));
        assert(!html.includes('>Humans<'));
        assert(!html.includes('AIs'));
        assert(!html.includes('Demo'));
        assert(!html.includes(LEAVER));
        assert(!html.includes(OTHER_LEAVER));
    },
);

Deno.test(
    'members pressed still renders today\'s rows',
    () => {
        const html = formerHtml(
            [
                makeHuman('self', 'Demo'),
                makeHuman(
                    'xdaJyuuPyHfffCGLhqDrOQ', 'Alice',
                ),
            ],
            'accepted',
        );
        assert(html.includes('>You<'));
        assert(html.includes('Demo'));
        assert(html.includes('>Humans<'));
        assert(html.includes('Alice'));
        assert(html.includes('data-member-id'));
        assert(!html.includes('member-row-former'));
        assert(!html.includes('Former member'));
    },
);
