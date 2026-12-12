import type { InvitationState } from './types.ts';

// Who asks a membership to move: the invitee, or the
// organization admin of its organization.
export type MembershipActor = 'invitee' | 'admin';

// The words of a membership transition the table has no
// row for, which a 409 answers.
export function membershipTransitionRefusal(
    from: InvitationState | 'none',
    to: InvitationState,
    actor: MembershipActor,
): string {
    return 'no transition from ' + from
        + ' to ' + to + ' for the ' + actor;
}

// An invitation of a person accepted here already: the one
// refusal of the invitation POST that means a member, as the
// client tells it from the other 409s.
export const ALREADY_MEMBER_REFUSAL = membershipTransitionRefusal(
    'accepted', 'pending', 'admin',
);
