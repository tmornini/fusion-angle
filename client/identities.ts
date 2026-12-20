import {
    Identity,
    type AIMemberEntity,
    type ClientRegistrationEntity,
    type ClientStatus,
    type Id,
    type IdentityEntity,
    type IdentityPiiEntity,
    type IdentityPii,
    type MemberPii,
} from '../shared/types.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
    HTTP_GONE,
} from '../shared/http-errors.ts';
import type { RequestContext } from './request-context.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    createSubscriptionChannel,
} from './channels.ts';
import { getOrganizationSeats } from './admin.ts';
import { getSeatMemberPii, memberPiiOf } from './members.ts';

// The identity surfaces derive from these stores: the
// roster and the detail read the seats, their member PII,
// and the caller's own identity PII; the detail's
// credential state reads identity_credentials.
const identityChanges =
    createSubscriptionChannel();

export function subscribeIdentityChanges(
    fn: () => void,
): () => void {
    return identityChanges.subscribe(fn);
}

// The caller's own identity PII, which only the caller's
// own detail holds.
export type OwnIdentityPii =
    | { readonly mine: true; readonly pii: IdentityPii }
    | { readonly mine: false };

// One identity as the identity detail shows it: named by
// its seat's member PII, with the caller's own identity
// PII where it is the caller's.
export type IdentityDetail = {
    readonly identity: Identity;
    readonly memberPii: MemberPii;
    readonly own: OwnIdentityPii;
};

// A person reads their seat's member PII; a service holds
// none. The identity PII is read for the caller's own id
// alone.
export async function getIdentity(
    ctx: RequestContext,
    id: Id,
): Promise<IdentityDetail> {
    const identity = new Identity((await ctx.GET<IdentityEntity>(
        `identities/${id}`,
    )).body().toValue());
    const [memberPii, own] = await Promise.all([
        identity.isPerson()
            ? getSeatMemberPii(ctx, id).then((held) => held.pii)
            : Promise.resolve<MemberPii>({ present: false }),
        id === ctx.identity.id
            ? getIdentityPii(ctx).then(
                (pii): OwnIdentityPii => ({ mine: true, pii }),
            )
            : Promise.resolve<OwnIdentityPii>({ mine: false }),
    ]);
    return { identity, memberPii, own };
}

// The display name for the caller's own identity PII where
// it is absent — removed, or never recorded. An identity is
// NOT a member, so this is distinct from the member-domain
// MEMBER_WITHOUT_PII_NAME: each domain names the absence in
// its own vocabulary.
export const IDENTITY_WITHOUT_PII_NAME = 'Identity without PII';

// The display name for a service identity with no name visible
// to the caller — a bare credentialed service, or one owned by
// another org. The service analog of IDENTITY_WITHOUT_PII_NAME.
export const UNNAMED_SERVICE_NAME = 'Service account';

// A service identity's display facet — named (its ai_members
// row is visible) or not. The nameless branch carries no id;
// the CALLER redacts it, mirroring the deleted PII branch.
export type ServiceFacet =
    | {
        readonly named: true;
        readonly name: string;
        readonly detail: string;
    }
    | { readonly named: false };

// One roster row, discriminated by kind. A person carries its
// seat's member PII (present or absent); a service carries its
// service facet (named or not). Neither branch ever falls back
// to the raw id — the CALLER decides how to render an absent
// name.
export type IdentityRosterRow =
    | {
        readonly kind: 'person';
        readonly id: Id;
        readonly pii: MemberPii;
    }
    | {
        readonly kind: 'service';
        readonly id: Id;
        readonly service: ServiceFacet;
    };

function serviceFacet(
    row: AIMemberEntity | undefined,
): ServiceFacet {
    return row
        ? {
            named: true,
            name: row.name,
            detail: row.description,
        }
        : { named: false };
}

// The accepted roster, in the seats' grant order, each
// person named by the member PII the roster joined to the
// seat. Service rows stay unnamed
// (serviceFacet(undefined)); an AI member has a service
// identity, so it reads as a row too.
export async function getIdentityRoster(
    ctx: RequestContext,
): Promise<IdentityRosterRow[]> {
    const seats = (await getOrganizationSeats(ctx))
        .map((seat) => seat.body().toValue());
    return seats.map((seat): IdentityRosterRow =>
        seat.identity_kind === 'service'
            ? {
                kind: 'service',
                id: seat.identity_id,
                service: serviceFacet(undefined),
            }
            : {
                kind: 'person',
                id: seat.identity_id,
                pii: memberPiiOf(seat.pii),
            });
}

// The caller's own identity PII. 404 (never written) and
// 410 (removed) surface as deleted — the CALLER, not this
// adapter, decides the display; any other refusal throws.
export async function getIdentityPii(
    ctx: RequestContext,
): Promise<IdentityPii> {
    try {
        const message = await ctx.GET<IdentityPiiEntity>(
            `identities/${ctx.identity.id}/pii`,
        );
        const row = message.body().toValue();
        return {
            deleted: false,
            name: row.name,
            email: row.email,
            phone: row.phone,
            bio: row.bio,
            message,
        };
    } catch (error) {
        if (error instanceof RequestError
            && (error.status === HTTP_NOT_FOUND
                || error.status === HTTP_GONE)) {
            return { deleted: true };
        }
        throw error;
    }
}

// One service identity's display facet, unnamed: no read here
// names a service (serviceFacet(undefined)). The CALLER
// redacts an absent name rather than leaking the id.
export async function getServiceFacet(
    _ctx: RequestContext,
    _id: Id,
): Promise<ServiceFacet> {
    return serviceFacet(undefined);
}

// The caller's removal of their own identity PII. Over held
// PII it names the head it replaces; over absent PII there
// is no head to name.
export async function deleteIdentityPii(
    ctx: RequestContext,
    current: IdentityPii,
): Promise<void> {
    await ctx.DELETE(
        `identities/${ctx.identity.id}/pii`,
        current.deleted ? undefined : [current.message],
    );
    identityChanges.notify();
}

// The client-registration facet as a tagged union: absence
// (never registered, or deregistered) is a branch, never a
// null — the CALLER renders the unregistered state. Wire
// snake_case crosses to domain camelCase HERE (the adapter
// is the divorce point of vocabulary). A registration
// keeps the message it was read from, so a write over it
// names the head it replaces.
export type ClientRegistration =
    | {
        readonly registered: true;
        readonly grantTypes: string;
        readonly redirectUris: string;
        readonly jwks: string;
        readonly aud: string;
        readonly status: ClientStatus;
        readonly message: HttpMessage<ClientRegistrationEntity>;
    }
    | { readonly registered: false };

export interface ClientRegistrationFields {
    readonly grantTypes: string;
    readonly redirectUris: string;
    readonly jwks: string;
    readonly aud: string;
    readonly status: ClientStatus;
}

export async function getClientRegistration(
    ctx: RequestContext,
    id: Id,
): Promise<ClientRegistration> {
    try {
        const message =
            await ctx.GET<ClientRegistrationEntity>(
                `identities/${id}/registration`,
            );
        const row = message.body().toValue();
        return {
            registered: true,
            grantTypes: row.grant_types,
            redirectUris: row.redirect_uris,
            jwks: row.jwks,
            aud: row.aud,
            status: row.status,
            message,
        };
    } catch (err) {
        if (
            err instanceof RequestError
            && (err.status === HTTP_NOT_FOUND
                || err.status === HTTP_GONE)
        ) {
            return { registered: false };
        }
        throw err;
    }
}

// A write over a held registration names the head it
// replaces; an unregistered identity has none, so its
// first registration goes unlatched.
export async function putClientRegistration(
    ctx: RequestContext,
    id: Id,
    fields: ClientRegistrationFields,
    current: ClientRegistration,
): Promise<HttpMessage<ClientRegistrationEntity>> {
    const saved = await ctx.PUT<ClientRegistrationEntity>(
        `identities/${id}/registration`,
        {
            grant_types: fields.grantTypes,
            redirect_uris: fields.redirectUris,
            jwks: fields.jwks,
            aud: fields.aud,
            status: fields.status,
        },
        current.registered ? [current.message] : undefined,
    );
    identityChanges.notify();
    return saved;
}

export async function deleteClientRegistration(
    ctx: RequestContext,
    id: Id,
    current: ClientRegistration,
): Promise<void> {
    await ctx.DELETE(
        `identities/${id}/registration`,
        current.registered ? [current.message] : undefined,
    );
    identityChanges.notify();
}
