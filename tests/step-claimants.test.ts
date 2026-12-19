import { assertEquals } from '@std/assert';
import { type Claimant, mayClaim } from '../shared/step-claimants.ts';
import type { GraphNode, Id } from '../shared/types.ts';

const SARAH = 'sarah';
const LISA = 'lisa';
const TONY = 'tony';
const GONE = 'gone-person';
const AI = 'ai-seat';

const current: ReadonlySet<Id> = new Set([SARAH, LISA, TONY, AI]);

function step(
    id: Id,
    roster: {
        memberIds: Id[];
        agentIds?: Id[];
        isArchive: boolean;
    },
): GraphNode {
    const node: GraphNode = {
        id,
        name: id,
        positionX: 0,
        positionY: 0,
        isCreate: false,
        isArchive: roster.isArchive,
        memberIds: roster.memberIds,
        attributes: [],
        taskInstructions: '',
    };
    if (roster.agentIds !== undefined) node.agentIds = roster.agentIds;
    return node;
}

function member(identityId: Id): Claimant {
    return { identityId, isOrganizationAdmin: false };
}

function admin(identityId: Id): Claimant {
    return { identityId, isOrganizationAdmin: true };
}

Deno.test(
    'a current member the step names in memberIds may claim',
    () => {
        const nodes = [step('s', { memberIds: [SARAH], isArchive: false })];
        assertEquals(mayClaim(nodes, 's', current, member(SARAH)), true);
    },
);

Deno.test(
    'a person who has left may not claim where they are named',
    () => {
        const nodes = [step('s', { memberIds: [GONE], isArchive: false })];
        assertEquals(mayClaim(nodes, 's', current, member(GONE)), false);
    },
);

Deno.test(
    'an AI seat that has left may not claim where agentIds names it',
    () => {
        const nodes = [step('s', {
            memberIds: [], agentIds: [GONE], isArchive: false,
        })];
        assertEquals(mayClaim(nodes, 's', current, member(GONE)), false);
    },
);

Deno.test('an AI seat named in agentIds may claim', () => {
    const nodes = [step('s', {
        memberIds: [LISA], agentIds: [AI], isArchive: false,
    })];
    assertEquals(mayClaim(nodes, 's', current, member(AI)), true);
});

Deno.test('an id named nowhere may not claim', () => {
    const nodes = [step('s', { memberIds: [SARAH], isArchive: false })];
    assertEquals(mayClaim(nodes, 's', current, member(LISA)), false);
});

Deno.test(
    'an organization admin is refused where a current person is listed',
    () => {
        const nodes = [step('s', { memberIds: [SARAH], isArchive: false })];
        assertEquals(mayClaim(nodes, 's', current, admin(TONY)), false);
    },
);

Deno.test(
    'an organization admin stands in where the step lists nobody, '
        + 'only the departed, or the departed and an AI',
    () => {
        const steps = [
            step('s', { memberIds: [], isArchive: false }),
            step('s', { memberIds: [GONE], isArchive: false }),
            step('s', {
                memberIds: [GONE], agentIds: [AI], isArchive: false,
            }),
        ];
        for (const node of steps) {
            assertEquals(
                mayClaim([node], 's', current, admin(TONY)),
                true,
            );
            assertEquals(
                mayClaim([node], 's', current, member(LISA)),
                false,
            );
        }
    },
);

Deno.test(
    'an organization admin stands in at a node the graph no longer '
        + 'holds; a member does not',
    () => {
        assertEquals(mayClaim([], 'gone', current, admin(TONY)), true);
        assertEquals(mayClaim([], 'gone', current, member(SARAH)), false);
    },
);

Deno.test('no one may claim at an archive step', () => {
    const nodes = [step('s', { memberIds: [SARAH], isArchive: true })];
    assertEquals(mayClaim(nodes, 's', current, member(SARAH)), false);
    assertEquals(mayClaim(nodes, 's', current, admin(TONY)), false);
    const empty = [step('s', { memberIds: [], isArchive: true })];
    assertEquals(mayClaim(empty, 's', current, admin(TONY)), false);
    assertEquals(mayClaim(empty, 's', current, member(SARAH)), false);
});

Deno.test(
    'a listed organization admin claims like any listed member',
    () => {
        const nodes = [step('s', {
            memberIds: [SARAH, TONY], isArchive: false,
        })];
        assertEquals(mayClaim(nodes, 's', current, admin(TONY)), true);
    },
);

Deno.test(
    'an organization admin who has left may not stand in',
    () => {
        const nodes = [step('s', { memberIds: [], isArchive: false })];
        assertEquals(mayClaim(nodes, 's', current, admin(GONE)), false);
    },
);

Deno.test(
    'a departed person beside a current one keeps the step listed',
    () => {
        const nodes = [step('s', {
            memberIds: [GONE, SARAH], isArchive: false,
        })];
        assertEquals(mayClaim(nodes, 's', current, admin(TONY)), false);
        assertEquals(mayClaim(nodes, 's', current, member(GONE)), false);
        assertEquals(mayClaim(nodes, 's', current, member(SARAH)), true);
    },
);
