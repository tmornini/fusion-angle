import type { GraphNode, Id } from './types.ts';

// Who may claim a work order at its current step. A
// caller is judged only while their membership is
// accepted, read now: a removed member's token outlives
// the removal. Then:
// 1. At an archive step no one may claim.
// 2. A member the step names in `memberIds` or
//    `agentIds` may claim.
// 3. An organization admin may also claim where
//    `memberIds` names no current member: nobody, only
//    people who have left, or a node the graph no longer
//    holds. An AI seat does not keep the organization
//    admins out: nothing claims as an AI seat yet, and a
//    working step needs a person (`validateFlowForCreation`).
export type Claimant = {
    readonly identityId: Id;
    readonly isOrganizationAdmin: boolean;
};

export function mayClaim(
    nodes: readonly GraphNode[],
    nodeId: Id,
    currentMemberIds: ReadonlySet<Id>,
    claimant: Claimant,
): boolean {
    if (!currentMemberIds.has(claimant.identityId)) {
        return false;
    }
    const node = nodes.find((n) => n.id === nodeId);
    if (node === undefined) return claimant.isOrganizationAdmin;
    if (node.isArchive) return false;
    if (
        node.memberIds.includes(claimant.identityId)
        || node.agentIds?.includes(claimant.identityId) === true
    ) {
        return true;
    }
    return claimant.isOrganizationAdmin
        && !node.memberIds.some((id) => currentMemberIds.has(id));
}
