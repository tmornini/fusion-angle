import type {
    Id,
    InvitationDelivery,
    InvitationInviterEntity,
    InvitationOrganizationEntity,
    InvitationState,
    MemberPiiBody,
    MembershipEntity,
    MembershipReadEntity,
} from '../shared/types.ts';
import {
    invitationExpiredAt,
    nowUtc,
} from '../shared/types.ts';
import { addUtcSeconds } from
    '../shared/work-order-claims.ts';
import {
    activeOrganization,
    type RequestContext,
} from './request-context.ts';
import {
    RequestError,
    HTTP_CONFLICT,
    HTTP_PRECONDITION_FAILED,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import { ALREADY_MEMBER_REFUSAL } from
    '../shared/membership-refusal.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    notifyMembershipChanges,
} from './membership-changes.ts';
export {
    subscribeInvitationChanges,
} from './membership-changes.ts';
import { postSessionRefresh } from './session-refresh.ts';
import type { ClientSession } from './client-session.ts';
import {
    principalFromToken,
} from '../shared/access-token-decode.ts';

// One membership as the invitee sees it. The id is the
// membership name. Names of the organization and the
// inviter are not on this wire; the two name reads,
// getInvitationOrganization and getInvitationInviter,
// answer them. The message is the part the page holds,
// and a later answer latches it.
export interface InvitationView {
    readonly id: Id;
    readonly organizationId: Id;
    readonly invitedAt: string;
    readonly expiresAt?: string;
    readonly state: InvitationState;
    readonly message: HttpMessage<MembershipEntity>;
}

export function invitationIsExpired<
    T extends { readonly expiresAt?: string },
>(
    view: T,
    now: string,
): view is T & { readonly expiresAt: string } {
    return view.expiresAt !== undefined
        && invitationExpiredAt(view.expiresAt, now);
}

export function omitExpiredPending<
    T extends {
        readonly state: InvitationState;
        readonly expiresAt?: string;
    },
>(
    rows: readonly T[],
    now: string,
): T[] {
    return rows.filter((row) =>
        row.state !== 'pending'
        || !invitationIsExpired(row, now),
    );
}

// One outstanding membership as the inviting organization
// admin sees it. The invitee's address is joined from the
// seat's member PII when the seat holds one; a removed
// member PII omits it. The view takes no name: a new address
// has none. A pending one carries its latest delivery, when one
// landed; with none it was not delivered.
export interface SentInvitation {
    readonly id: Id;
    readonly organizationId: Id;
    readonly identityId: Id;
    readonly invitedAt: string;
    readonly expiresAt?: string;
    readonly state: InvitationState;
    readonly inviteeEmail?: string;
    readonly latestDelivery?: InvitationDelivery;
    readonly message: HttpMessage<MembershipEntity>;
}

function inviteeViewOf(
    message: HttpMessage<MembershipEntity>,
): InvitationView {
    const row = message.body().toValue();
    const view: InvitationView = {
        id: row.id,
        organizationId: row.organization_id,
        invitedAt: row.at,
        state: row.state,
        message,
    };
    if (row.state !== 'pending') return view;
    return { ...view, expiresAt: row.expires_at };
}

function sentViewOf(
    message: HttpMessage<MembershipReadEntity>,
): SentInvitation {
    const row = message.body().toValue();
    const view: SentInvitation = {
        id: row.id,
        organizationId: row.organization_id,
        identityId: row.identity_id,
        invitedAt: row.at,
        state: row.state,
        ...(row.pii === undefined || row.pii.email === ''
            ? {}
            : { inviteeEmail: row.pii.email }),
        ...(row.latest_delivery === undefined
            ? {}
            : { latestDelivery: row.latest_delivery }),
        message: message as HttpMessage<MembershipEntity>,
    };
    if (row.state !== 'pending') return view;
    return { ...view, expiresAt: row.expires_at };
}

// The caller's own memberships. The server fences by
// the verified identity. Omitting state reads every
// state; the invitations page and the bell pass pending.
export async function getInvitations(
    ctx: RequestContext,
    state?: InvitationState,
): Promise<InvitationView[]> {
    const query = state === undefined
        ? ''
        : '?state=' + state;
    const parts = await ctx.GETCollection<MembershipEntity>(
        'identities/' + ctx.identity.id
            + '/invitations/' + query,
    );
    return omitExpiredPending(
        parts.map(inviteeViewOf), nowUtc(),
    );
}

function invitationPath(ctx: RequestContext, id: Id): string {
    return 'identities/' + ctx.identity.id + '/invitations/' + id;
}

// The inviting organization's name, while the invitation
// is pending and unexpired; a refusal throws.
export async function getInvitationOrganization(
    ctx: RequestContext,
    id: Id,
): Promise<HttpMessage<InvitationOrganizationEntity>> {
    return ctx.GET<InvitationOrganizationEntity>(
        invitationPath(ctx, id) + '/organization',
    );
}

// The inviter's name; 410 once they removed their details.
export async function getInvitationInviter(
    ctx: RequestContext,
    id: Id,
): Promise<HttpMessage<InvitationInviterEntity>> {
    return ctx.GET<InvitationInviterEntity>(
        invitationPath(ctx, id) + '/inviter',
    );
}

// One invitation as the invitee sees it now — the head
// a refused answer is judged against.
async function getInvitation(
    ctx: RequestContext,
    id: Id,
): Promise<InvitationView> {
    return inviteeViewOf(await ctx.GET<MembershipEntity>(
        invitationPath(ctx, id),
    ));
}

// The active organization's invitations in one state.
// The organization box passes the selector's state.
export async function getSentInvitations(
    ctx: RequestContext,
    state: InvitationState,
): Promise<SentInvitation[]> {
    const parts = await ctx.GETCollection<MembershipReadEntity>(
        'organizations/'
            + activeOrganization(ctx)
            + '/invitations/?state=' + state,
    );
    return omitExpiredPending(
        parts.map(sentViewOf), nowUtc(),
    );
}

// Invite an address to the organization admin's active
// organization; the server lands an identity for a new one.
// 'granted' covers an invitation that lands and a repeated
// pending one, and keeps the invitation the server answered,
// whose id names its row in the sent list. A 409 is
// 'already-member' when it refuses a person accepted here,
// and 'contended' otherwise: the invitation moved under the
// server's attempts, and nothing landed. A 429 is 'limited':
// the address's invitation counter or the organization's is
// spent for now.
export type InvitationOutcome =
    | {
        readonly kind: 'granted';
        readonly invitation: HttpMessage<MembershipEntity>;
    }
    | { readonly kind: 'already-member' }
    | { readonly kind: 'contended' }
    | { readonly kind: 'limited' };

export const INVITATION_EXPIRY_DAYS = 14;

function invitationExpiresAt(at: string): string {
    return addUtcSeconds(at, INVITATION_EXPIRY_DAYS
        * 24 * 60 * 60);
}

export async function postInvitation(
    ctx: RequestContext,
    email: string,
): Promise<InvitationOutcome> {
    const at = nowUtc();
    let invitation: HttpMessage<MembershipEntity>;
    try {
        invitation = await ctx.POST<MembershipEntity>(
            'organizations/'
                + activeOrganization(ctx)
                + '/invitations/',
            {
                email,
                at,
                expiresAt: invitationExpiresAt(at),
            },
        );
    } catch (err) {
        if (
            err instanceof RequestError
            && err.status === HTTP_CONFLICT
        ) {
            return err.response.query('body.error').toText()
                    === ALREADY_MEMBER_REFUSAL
                ? { kind: 'already-member' }
                : { kind: 'contended' };
        }
        if (
            err instanceof RequestError
            && err.status === HTTP_TOO_MANY_REQUESTS
        ) {
            return { kind: 'limited' };
        }
        throw err;
    }
    notifyMembershipChanges();
    return { kind: 'granted', invitation };
}

// Resend a pending invitation's mail (organization admin).
// The held invitation's message is the latch, so a 412 says
// it moved. The answer is the delivery event that landed:
// { at, outcome }.
export async function postInvitationDelivery(
    ctx: RequestContext,
    invitation: HttpMessage<MembershipEntity>,
): Promise<HttpMessage<InvitationDelivery>> {
    const id = invitation.query('body.id');
    if (!id.exists()) {
        throw new Error('the held invitation names no id');
    }
    const delivery = await ctx.POST<InvitationDelivery>(
        'organizations/'
            + activeOrganization(ctx)
            + '/invitations/' + id.toText() + '/deliveries/',
        { at: nowUtc() },
        [invitation],
    );
    notifyMembershipChanges();
    return delivery;
}

export class SessionRemintFailedError extends Error {
    constructor(cause: unknown) {
        super(
            'invitation accepted, but the session was not'
            + ' re-minted — sign in again to see the new'
            + ' organization',
            { cause },
        );
    }
}

// An answer latched on a head that has since moved. The
// server stored nothing; `current` is the invitation as
// it stands, for the page to hold in place of the row
// it answered.
export class InvitationChangedError extends Error {
    readonly current: InvitationView;

    constructor(current: InvitationView) {
        super(
            'the invitation changed before the answer'
            + ' landed; it is now ' + current.state,
        );
        this.current = current;
    }
}

// Accept an invitation — the server writes the membership in
// the invitation's organization (type:"member"), appends 'accepted',
// and lands `pii` as the seat's member PII in one atomic
// batch. Then remint via the refresh grant so the access
// token gains the new member:O claim (roles bake only at
// mint). The committed seat's bell rings either way.
export async function postInvitationAcceptance(
    ctx: RequestContext,
    invitation: InvitationView,
    pii: MemberPiiBody,
): Promise<void> {
    const organizationId = invitation.message
        .body().toValue().organization_id;
    try {
        await ctx.PUT(
            invitationPath(ctx, invitation.id),
            { state: 'accepted', at: nowUtc(), pii },
            [invitation.message],
        );
    } catch (err) {
        // A 412 names a head past the held one: read it
        // and raise it as the refusal. Any other fault
        // is its own.
        if (
            !(err instanceof RequestError)
            || err.status !== HTTP_PRECONDITION_FAILED
        ) {
            throw err;
        }
        throw new InvitationChangedError(
            await getInvitation(ctx, invitation.id),
        );
    }
    try {
        await remintSessionClaims(ctx, organizationId);
    } finally {
        notifyMembershipChanges();
    }
}

// Re-bake access-token roles from live memberships. The grant
// rides AFTER any in-flight facade refresh — one jti presented
// twice is replay, and replay revokes the chain — and the token
// it yields must list the accepted organization: a peer tab's
// broadcast can serve the mutex a token minted before the seat.
// One more grant, then a named failure. Two attempts, no loop.
// A refresh that fails after the accept committed is named,
// never swallowed — the page renders it. A 401 is the
// recovery layer's to recover.
async function remintSessionClaims(
    ctx: RequestContext,
    organizationId: Id,
): Promise<void> {
    if (
        !ctx.session.isCookieSession()
        && ctx.session.getSessionCredentials() === null
    ) {
        return;
    }
    const first = await postRemintRefresh(ctx);
    if (listsOrganization(first, organizationId)) {
        return;
    }
    const second = await postRemintRefresh(ctx);
    if (listsOrganization(second, organizationId)) {
        return;
    }
    throw new SessionRemintFailedError(new Error(
        'the re-minted token does not list ' + organizationId,
    ));
}

function listsOrganization(
    accessToken: string,
    organizationId: Id,
): boolean {
    const principal = principalFromToken(accessToken);
    if (principal.organization === organizationId) {
        return true;
    }
    return principal.organizations !== undefined
        && principal.organizations.includes(organizationId);
}

// The one try: it wraps only the refresh grant. The stored
// refresh token is read INSIDE the flight, after any earlier
// flight has rotated it.
async function postRemintRefresh(
    ctx: RequestContext,
): Promise<string> {
    let access: string | null;
    try {
        access = await ctx.session.runRefreshAfterInFlight(
            async () => {
                const creds = await postSessionRefresh(
                    ctx, storedRefreshToken(ctx.session),
                );
                ctx.session.putSessionCredentials(creds);
                return creds.accessToken;
            },
        );
    } catch (err) {
        throw new SessionRemintFailedError(err);
    }
    if (access === null) {
        throw new SessionRemintFailedError(new Error(
            'the refresh grant yielded no access token',
        ));
    }
    ctx.session.putSessionToken(access);
    return access;
}

function storedRefreshToken(session: ClientSession): string {
    if (session.isCookieSession()) {
        return '';
    }
    const stored = session.getSessionCredentials();
    if (stored === null) {
        throw new Error('no session credentials to re-mint');
    }
    return stored.refreshToken;
}

export async function postInvitationDecline(
    ctx: RequestContext,
    invitation: InvitationView,
): Promise<void> {
    await ctx.PUT(
        invitationPath(ctx, invitation.id),
        { state: 'declined', at: nowUtc() },
        [invitation.message],
    );
    notifyMembershipChanges();
}

// Cancel a pending invitation (admin only). The invitation row
// persists as audit; a 'revoked' event supersedes the pending.
// The admin reads it on the organization nest, whose head tag
// the revocation latches.
export async function postInvitationRevocation(
    ctx: RequestContext,
    invitation: SentInvitation,
): Promise<void> {
    await ctx.PUT(
        'organizations/'
            + activeOrganization(ctx)
            + '/invitations/' + invitation.id,
        { state: 'revoked', at: nowUtc() },
        [invitation.message],
    );
    notifyMembershipChanges();
}
