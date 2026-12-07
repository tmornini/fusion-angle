import {
    collapseSidebar
        as persistSidebarCollapsed,
} from './state.ts';
import { $$, $required } from './dom.ts';
import { log } from './logger.ts';
import { showToast } from './toast.ts';
import {
    initActiveNavItem,
} from './nav-highlight.ts';
import {
    mutateSidebarMember,
} from './sidebar-member.ts';
import {
    initMobileDrawer,
} from './mobile-drawer.ts';
import {
    mutateHeaderInfo,
} from './header-info.ts';
import {
    mutateInvitationsBell,
} from './invitations-indicator.ts';
import { navigateTo } from './navigation.ts';
import { getClient, sessionContext } from './client.ts';
import type {
    OrganizationEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    postSessionLogout,
} from '../../client/session-logout.ts';
import { endLiveUpdates } from './live-updates.ts';

function initSidebar(): void {
    function toggleSidebar(): void {
        const root =
            document.documentElement;
        const isCollapsed = !root
            .classList
            .contains('sidebar-collapsed');
        try {
            persistSidebarCollapsed(
                isCollapsed,
            );
        } catch (err) {
            log.warn(
                'sidebar persist failed',
                'layout',
                err,
            );
            showToast(
                'Failed to save'
                + ' sidebar state.',
                'error',
            );
        }
    }

    $required(
        '#sidebar-toggle', document,
    ).addEventListener(
        'click', toggleSidebar,
    );
}

// Bind every [data-signout] control. The desktop top
// bar and the mobile header each carry one, last in
// .header-actions. The server revoke is best-effort:
// postSessionLogout always scrubs the local session
// in its finally, so we navigate to the login page
// regardless — a failed revoke is logged, never a
// reason to strand the user. The notification stream
// ends first, and stays ended.
function initSignOut(): void {
    const signOut = async (): Promise<void> => {
        endLiveUpdates();
        try {
            await postSessionLogout(sessionContext());
        } catch (err) {
            log.warn('sign-out revoke failed', 'layout', err);
        } finally {
            navigateTo('auth');
        }
    };
    $$('[data-signout]', document)
        .forEach(el =>
            el.addEventListener('click', signOut));
}

async function initSidebarLayout(
    bootOrganizations:
        readonly HttpMessage<OrganizationEntity>[] | null
        = null,
): Promise<void> {
    initActiveNavItem();
    initSidebar();
    initSignOut();
    initMobileDrawer();
    // The identity-scoped widgets — the member chip
    // name and the invitations bell — render for any
    // logged-in visitor, even a zero-membership
    // identity on its invitations page. The header
    // strip is organization-scoped, so it joins only
    // for a scoped session. On an auth-exempt page
    // with no logged-in visitor the holder is the
    // anonymous seed, so we skip every read rather
    // than fire one that 401s 'anonymous principal'
    // or throws 'no active organization'.
    if (getClient().sessionIsAuthenticated()) {
        // Each widget settles independently. A denial
        // of the header's organization reads must not
        // suppress the invitations bell. allSettled
        // keeps one widget's denial from suppressing
        // the others; rejections are logged, never
        // swallowed.
        const widgets: Array<Promise<void>> = [
            mutateSidebarMember(),
            mutateInvitationsBell(),
        ];
        if (getClient().sessionIsOrganizationScoped()) {
            widgets.push(
                mutateHeaderInfo(bootOrganizations),
            );
        }
        const results = await Promise.allSettled(widgets);
        for (const result of results) {
            if (result.status === 'rejected') {
                log.warn(
                    'sidebar widget failed to load',
                    'layout', result.reason,
                );
            }
        }
    }
}

export { initSidebarLayout };
