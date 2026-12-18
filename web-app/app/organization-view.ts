import type {
    MembershipEntity,
    OrganizationEntity,
} from '../../shared/types.ts';
import {
    DISPLAY_ABSENT,
    formatCalendarDate,
} from './format.ts';
import type { RequestContext } from '../../client/request-context.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    getOrganizationEntity,
    getOrganizationSeats,
    type GeneralInfoDraft,
} from '../../client/admin.ts';
import { refusalSentenceOf } from './error-helpers.ts';
import {
    HTTP_BAD_REQUEST,
    HTTP_TOO_MANY_REQUESTS,
    RequestError,
} from '../../shared/http-errors.ts';

const SAVE_FAILED = 'Failed to save organization';

// What a failed save of the organization's general
// information tells the person: the reason the server gives
// for a 400 or a 429, said as a sentence, and the plain
// failure for every other answer and for none.
export function organizationSaveFailedWords(err: unknown): string {
    if (
        err instanceof RequestError
        && (err.status === HTTP_BAD_REQUEST
            || err.status === HTTP_TOO_MANY_REQUESTS)
    ) {
        return refusalSentenceOf(err) ?? SAVE_FAILED;
    }
    return SAVE_FAILED;
}

// Ledger-derived facts about the org, computed at read time:
// seat usage counts DISTINCT identities in the memberships
// ledger (org-fenced through the org-owned fence).
export interface OrganizationDerived {
    readonly usedSeats: number;
}

export class Organization {
    readonly message: HttpMessage<OrganizationEntity>;
    readonly #entity: OrganizationEntity;
    readonly #derived: OrganizationDerived;

    constructor(
        message: HttpMessage<OrganizationEntity>,
        derived: OrganizationDerived,
    ) {
        this.message = message;
        this.#entity = message.body().toValue();
        this.#derived = derived;
    }

    nameText(): string {
        return this.#entity.name;
    }

    domainText(): string {
        return this.#entity.domain;
    }

    toGeneralInfoDraft(): GeneralInfoDraft {
        return {
            name: this.#entity.name,
            domain: this.#entity.domain,
        };
    }

    seatsUsage(): {
        used: number;
        total: number;
        percent: number;
    } {
        const used = this.#derived.usedSeats;
        const total = this.#entity.seats;
        const percent = total > 0
            ? Math.min(
                100,
                (used / total) * 100,
            )
            : 0;
        return { used, total, percent };
    }

    usedSeats(): number {
        return this.#derived.usedSeats;
    }

    totalSeats(): number {
        return this.#entity.seats;
    }

    projectsLimit(): number {
        return this.#entity.projects_limit;
    }

    ideasLimit(): number {
        return this.#entity.ideas_limit;
    }

    nextBillingDate(): string {
        return this.#entity.next_billing === ''
            ? DISPLAY_ABSENT
            : formatCalendarDate(
                this.#entity.next_billing,
            );
    }
}

// Derive seat usage from the memberships ledger.
// The read is org-fenced through the org-owned fence —
// so the count is the active org's slice.
async function deriveOrganizationFacts(
    ctx: RequestContext,
    seatsP?: Promise<
        readonly HttpMessage<MembershipEntity>[]
    >,
): Promise<OrganizationDerived> {
    const seats = seatsP !== undefined
        ? await seatsP
        : await getOrganizationSeats(ctx);
    const identities = new Set(
        seats.map(m => m.body().toValue().identity_id),
    );
    return {
        usedSeats: identities.size,
    };
}

export async function getOrganization(
    ctx: RequestContext,
    seatsP?: Promise<
        readonly HttpMessage<MembershipEntity>[]
    >,
): Promise<Organization> {
    const [message, derived] = await Promise.all([
        getOrganizationEntity(ctx),
        deriveOrganizationFacts(ctx, seatsP),
    ]);
    return new Organization(message, derived);
}
