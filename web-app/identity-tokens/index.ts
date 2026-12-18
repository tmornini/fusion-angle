import {
    $, $required, populateIcons,
} from '../app/dom.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { navigateTo } from '../app/navigation.ts';
import { ICON_SIZE, iconArrowLeft } from '../app/icons.ts';
import {
    getTokenChainsFor,
    subscribeIdentityTokenChanges,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import {
    IdentityTokensPresenter,
} from '../app/presenters/index.ts';

export async function init(
    params?: Record<string, string>,
): Promise<void> {
    const identityId = params?.identityId;
    if (!identityId) {
        navigateTo('identities');
        return;
    }

    populateIcons([
        [
            '#identity-tokens-back-icon',
            iconArrowLeft(ICON_SIZE.xl, ''),
        ],
    ]);
    $('#identity-tokens-back', document)
        ?.addEventListener('click', () => {
            navigateTo('identities', { id: identityId });
        });
    await load(identityId);
}

// The page's read, which Try Again runs again; what init
// binds stays bound once.
async function load(identityId: string): Promise<void> {
    const list = $required(
        '#identity-tokens-list', document,
    );

    const ctx = sessionContext();
    await loadInto({
        container: list,
        skeleton: buildSkeleton('table', 3),
        fetch: () => getTokenChainsFor(
            ctx, identityId,
        ),
        retry: () => load(identityId),
        onData: chains => {
            new IdentityTokensPresenter(chains)
                .render(list);

            const refresh =
                async (): Promise<void> => {
                    const fresh =
                        await getTokenChainsFor(
                            sessionContext(),
                            identityId,
                        );
                    new IdentityTokensPresenter(
                        fresh,
                    ).render(list);
                };
            subscribeIdentityTokenChanges(
                () => void refresh(),
            );
        },
    });
}
