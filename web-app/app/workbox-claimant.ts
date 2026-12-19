import {
    activeOrganization,
    type RequestContext,
} from '../../client/request-context.ts';
import { projectClaimRolesForOrganization } from
    '../../api/authorization.ts';
import type { Claimant } from '../../shared/step-claimants.ts';

// Who this session claims as. The roles are the token's,
// projected onto the active organization: the server reads
// the same roles from the same token, so the page and the
// gate judge one claimant.
export function claimantOf(ctx: RequestContext): Claimant {
    return {
        identityId: ctx.identity.id,
        isOrganizationAdmin: projectClaimRolesForOrganization(
            ctx.identity.roles,
            activeOrganization(ctx),
        ).includes('admin'),
    };
}
