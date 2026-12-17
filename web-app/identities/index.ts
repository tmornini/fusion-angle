import { $, $required } from '../app/dom.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { CardPicker } from '../app/card-picker.ts';
import { bindListSearch } from '../app/list-search.ts';
import {
    initIdentityPanel,
    openIdentity,
    openIdentityId,
} from './identity-panel.ts';
import {
    getIdentityRoster,
    subscribeIdentityChanges,
    type IdentityRosterRow,
    type RequestContext,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import {
    IdentityRosterPresenter,
    identitySearchFields,
    searchedItems,
} from '../app/presenters/index.ts';

const { signal } = createPageAbort();

let identityListEl: HTMLElement | null = null;
let picker: CardPicker | null = null;
let roster: readonly IdentityRosterRow[] = [];
let searchText = '';

export async function init(
    params?: Record<string, string>,
): Promise<void> {
    const list = $required(
        '#identity-list', document,
    );
    const panel = $required('#identity-panel', document);
    // The named identity's read, so the page is ready once
    // both sides have painted.
    let opened: Promise<void> = Promise.resolve();

    const ctx = sessionContext();
    await loadInto({
        container: list,
        skeleton: buildSkeleton('table', 5),
        fetch: () => getIdentityRoster(ctx),
        retry: () => init(params),
        onData: loaded => {
            roster = loaded;
            identityListEl = list;
            initIdentityPanel(panel, signal);
            const cards: CardPicker = new CardPicker({
                list,
                panel,
                cardAttribute: 'data-identity-id',
                openId: openIdentityId,
                holdsInput: holdsNothing,
                pick: (id) => {
                    cards.pickBeside(
                        id, holdsNothing,
                        (picked) => void openIdentity(picked),
                    );
                },
            }, signal);
            picker = cards;
            renderRoster();
            opened = openNamedOrFirst(cards, params?.id);
            bindListSearch(
                '#identity-search', '#identity-search-icon',
                onSearch, signal,
            );
            subscribeIdentityChanges(
                () => void refresh(
                    sessionContext(),
                ),
            );
        },
    });
    await opened;
}

// The identity's panel commits each change as it is made:
// no form holds typed values a pick would drop.
function holdsNothing(): boolean {
    return false;
}

function onSearch(text: string): void {
    searchText = text;
    renderRoster();
}

function renderRoster(): void {
    if (!identityListEl || !picker) return;
    const list = identityListEl;
    const presenter = new IdentityRosterPresenter(
        searchedItems(roster, searchText, identitySearchFields),
    );
    picker.repaintCards(() => presenter.render(list));
    picker.markOpen();
}

async function refresh(
    ctx: RequestContext,
): Promise<void> {
    if (!identityListEl) return;
    roster = await getIdentityRoster(ctx);
    renderRoster();
}

// The address names the identity to open; with none named,
// or one no longer listed, the first card opens.
function openNamedOrFirst(
    cards: CardPicker,
    named: string | undefined,
): Promise<void> {
    const listed = named !== undefined
        && identityListEl !== null
        && $(
            `[data-identity-id="${CSS.escape(named)}"]`,
            identityListEl,
        ) !== null;
    const id = listed ? named : cards.firstId();
    if (id === null) return Promise.resolve();
    const opened = openIdentity(id);
    cards.markOpen();
    // A link to one lands on it, wherever the layout put
    // its panel.
    return listed ? opened.then(() => cards.showPanel()) : opened;
}
