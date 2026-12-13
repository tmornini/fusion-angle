import { $required } from '../app/dom.ts';
import { showToast } from '../app/toast.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import { extractErrorMessage } from '../app/error-helpers.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { log } from '../app/logger.ts';
import {
    getInvitationInviter,
    getInvitationOrganization,
    getInvitations,
    InvitationChangedError,
    invitationIsExpired,
    postInvitationAcceptance,
    postInvitationDecline,
    subscribeInvitationChanges,
    type InvitationView,
    type RequestContext,
} from '../../client/index.ts';
import {
    HTTP_GONE, HTTP_NOT_FOUND, RequestError,
} from '../../shared/http-errors.ts';
import type { HttpMessage } from '../../shared/http-message/http-message.ts';
import { nowUtc } from '../../shared/types.ts';
import { sessionContext } from '../app/client.ts';
import {
    InvitationListPresenter,
    refusedRow,
    type InviteeRow,
} from '../app/presenters/index.ts';

const { signal } = createPageAbort();

const INVITATION_CHANGED_NOTICE =
    'This invitation changed — your answer did not land';

let listEl: HTMLElement | null = null;
let invitations: InviteeRow[] = [];

// A 404 is an offer that ended or expired after the list
// was read, or an inviter who has no details at all; a 410
// is an inviter who removed theirs. Either leaves the row
// without that name, and so does an empty one; any other
// failure surfaces.
async function nameOrAbsent(
    read: Promise<HttpMessage<{ readonly name: string }>>,
): Promise<string | undefined> {
    let message: HttpMessage<{ readonly name: string }>;
    try {
        message = await read;
    } catch (err) {
        if (err instanceof RequestError
            && (err.status === HTTP_NOT_FOUND
                || err.status === HTTP_GONE)) {
            return undefined;
        }
        throw err;
    }
    const { name } = message.body().toValue();
    return name === '' ? undefined : name;
}

// The card paints once, with both names.
export async function readInviteeRows(
    ctx: RequestContext,
): Promise<InviteeRow[]> {
    const views = await getInvitations(ctx, 'pending');
    return Promise.all(views.map(async (view) => {
        const [organizationName, inviterName] = await Promise.all([
            nameOrAbsent(getInvitationOrganization(ctx, view.id)),
            nameOrAbsent(getInvitationInviter(ctx, view.id)),
        ]);
        return {
            ...view,
            ...(organizationName !== undefined ? { organizationName } : {}),
            ...(inviterName !== undefined ? { inviterName } : {}),
        };
    }));
}

export async function init(): Promise<void> {
    const container = $required(
        '#invitations-list', document,
    );
    listEl = container;
    await loadInto({
        container,
        skeleton: buildSkeleton('table', 3),
        fetch: () => readInviteeRows(sessionContext()),
        retry: init,
        onData: loaded => {
            invitations = loaded;
            rerender();
            container.addEventListener(
                'click', onListClick, { signal });
            subscribeInvitationChanges(
                () => void refresh(),
            );
        },
    });
}

function rerender(): void {
    if (!listEl) return;
    new InvitationListPresenter(invitations).render(listEl);
}

async function refresh(): Promise<void> {
    if (!listEl) return;
    invitations = await readInviteeRows(sessionContext());
    rerender();
}

async function onListClick(e: MouseEvent): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('[data-invitation-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-invitation-action');
    const id = target
        .closest('[data-invitation-id]')
        ?.getAttribute('data-invitation-id');
    if (!id) return;
    const invitation = invitations.find(
        inv => inv.id === id,
    );
    if (invitation === undefined) return;
    try {
        if (action === 'accept') {
            const now = nowUtc();
            if (invitationIsExpired(invitation, now)) {
                showToast(
                    'the invitation expired at '
                        + invitation.expiresAt,
                    'error',
                );
                rerender();
                return;
            }
            await postInvitationAcceptance(
                sessionContext(), invitation,
            );
            showToast('Invitation accepted', 'success');
        } else if (action === 'decline') {
            await postInvitationDecline(
                sessionContext(), invitation,
            );
            showToast('Invitation declined', 'success');
        } else {
            return;
        }
    } catch (err) {
        if (err instanceof InvitationChangedError) {
            repaintChanged(err.current);
            return;
        }
        log.error(
            'invitation action failed', 'invitations', err);
        showToast(
            'Failed: ' + extractErrorMessage(err), 'error');
    }
    // The list re-renders via the change subscription the post*
    // adapters notify — no explicit refresh, no double read.
}

// A refused answer repaints its row as it now stands —
// revoked, declined, or pending at a fresh tag — in
// place. The pending-only list drops it on the next
// read.
function repaintChanged(current: InvitationView): void {
    invitations = invitations.map(
        inv => inv.id === current.id ? refusedRow(inv, current) : inv,
    );
    rerender();
    showToast(INVITATION_CHANGED_NOTICE, 'warning');
}
