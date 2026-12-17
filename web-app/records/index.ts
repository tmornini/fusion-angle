import {
    $, $required, getRequiredAttribute,
    populateIcons,
} from '../app/dom.ts';
import {
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import { subscribeOnce } from '../../client/channels.ts';
import { handlePageLoadError } from '../app/page-loader.ts';
import {
    ICON_SIZE,
    iconPlus, iconDatabase,
} from '../app/icons.ts';
import { navigateTo } from '../app/navigation.ts';
import { getHref, putAddress } from
    '../app/adapters/location.ts';
import { addressWithout } from '../app/item-address.ts';
import { CardPicker } from '../app/card-picker.ts';
import {
    initRecordPanel,
    openRecord,
    openRecordId,
    recordIsEditing,
} from './record-panel.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import {
    getRecords,
    putRecord,
    recordOf,
    subscribeRecordChanges,
    type RecordWithCounts,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import { isRecordState, documentFieldsOf } from '../../shared/types.ts';
import {
    RecordListPresenter,
    buildInitialRecordListState,
    applyRecordListUpdate,
    applyRecordFilterToggle,
    applyRecordSearch,
    type RecordListState,
} from '../app/presenters/index.ts';
import { bindListSearch } from '../app/list-search.ts';
import {
    initDragReorder,
} from '../app/drag-reorder.ts';
import { ListSelection } from '../app/list-selection.ts';

const { signal } = createPageAbort();

let recordState: RecordListState | null = null;
let listEl: HTMLElement | null = null;
let badgesEl: HTMLElement | null = null;
let panelEl: HTMLElement | null = null;
let picker: CardPicker | null = null;

export async function init(
    params?: Record<string, string>,
): Promise<void> {
    populateIcons([
        ['#create-btn-icon', iconPlus(ICON_SIZE.base, '')],
    ]);
    $('#create-record-btn', document)
        ?.addEventListener(
            'click',
            () => navigateTo('record-create'),
            { signal },
        );
    await load(params);
}

// The page's reads, which Try Again and the first record of
// an empty list run again; what init binds stays bound once.
async function load(
    params?: Record<string, string>,
): Promise<void> {
    const recordsListEl = $required(
        '#records-list', document,
    );

    panelEl = $required('#record-panel', document);
    // The first record's read, so the page is ready once
    // both sides have painted.
    let opened: Promise<void> = Promise.resolve();

    const ctx = sessionContext();
    await loadInto({
        container: recordsListEl,
        skeleton: buildSkeleton('card-list', 4),
        fetch: () => getRecords(ctx),
        retry: () => load(params),
        emptyState: {
            icon: iconDatabase(ICON_SIZE['2xl'], ''),
            title: 'No Records Yet',
            description:
                'Define a data shape to bind'
                + ' to one or more flows.',
            action: {
                label: 'Add your first record',
                href: 'create.html',
            },
            onEmpty: () => {
                panelEl?.classList.add('hidden');
                $(
                    '#create-record-btn',
                    document,
                )?.classList.add('hidden');
                subscribeOnce(
                    subscribeRecordChanges, () => load(),
                    err => handlePageLoadError('records', err),
                );
            },
        },
        onData: records => {
            opened = onRecordsLoaded(
                records, recordsListEl, params,
            );
        },
    });
    await opened;
}

// The address names the record to open; with none named,
// the first one listed opens.
function onRecordsLoaded(
    records: RecordWithCounts[],
    recordsListEl: HTMLElement,
    params: Record<string, string> | undefined,
): Promise<void> {
    // The button is static markup: the empty render hides it
    // (onEmpty) and a populated one shows it again, so the
    // empty→populated re-init keeps its CTA.
    $('#create-record-btn', document)
        ?.classList.remove('hidden');
    recordState =
        buildInitialRecordListState(records);
    listEl = recordsListEl;
    badgesEl = $('#status-badges', document);
    const panel = $required('#record-panel', document);
    const cards: CardPicker = new CardPicker({
        list: recordsListEl,
        panel,
        cardAttribute: 'data-record-card',
        openId: openRecordId,
        holdsInput: recordIsEditing,
        pick: (id) => {
            cards.pickBeside(id, recordIsEditing, openPicked);
        },
    }, signal);
    picker = cards;

    rerenderRecords();
    if (badgesEl) {
        badgesEl.addEventListener(
            'click', onBadgeClick,
            { signal },
        );
    }
    bindListSearch(
        '#record-search', '#record-search-icon',
        onSearch, signal,
    );
    panel.classList.remove('hidden');
    initRecordPanel(panel, signal);

    subscribeRecordChanges(refreshRecords);

    // Records have no action that runs on many: a group
    // only moves.
    const selection = new ListSelection<RecordWithCounts>({
        list: listEl,
        cardAttribute: 'data-record-card',
        noun: { one: 'record', many: 'records' },
        openId: openRecordId,
        itemsOf: listedRecords,
        nameOf: r => r.record.nameText(),
        actions: [],
        save: saveRecordPosition,
        reread: () => void refreshRecords(),
    }, signal);
    initDragReorder(
        listEl,
        '[data-record-card]',
        'data-record-card',
        (id, newPosition) =>
            void saveRecordPosition(id, newPosition),
        selection,
    );

    const first = new RecordListPresenter(recordState)
        .firstId();
    const id = params?.id ?? first;
    if (id === null) return Promise.resolve();
    const opened = openRecord(id, params?.instance);
    cards.markOpen();
    return opened;
}

function listedRecords(
    ids: readonly string[],
): readonly RecordWithCounts[] {
    if (!recordState) return [];
    const records = recordState.records;
    return ids.flatMap(id =>
        records.filter(r => r.record.idForLink() === id));
}

async function refreshRecords(): Promise<void> {
    if (!recordState || !listEl) return;
    const updated = await getRecords(
        sessionContext(),
    );
    recordState = applyRecordListUpdate(
        recordState, updated,
    );
    rerenderRecords();
}

// One card's new place in the list, from a drag, the
// handle's arrow keys, or the selection bar.
async function saveRecordPosition(
    id: string, position: number,
): Promise<void> {
    if (!recordState) return;
    const found = recordState.records.find(
        r => r.record.idForLink() === id,
    );
    if (!found) return;
    const held = found.record.message;
    const saved = await putRecord(
        sessionContext(), held,
        { ...documentFieldsOf(held), position },
    );
    // The next drag of this card latches the head this
    // save made, not the one it replaced.
    if (!recordState) return;
    recordState = applyRecordListUpdate(
        recordState,
        recordState.records.map(r =>
            r.record.idForLink() === id
                ? { ...r, record: recordOf(saved) }
                : r),
    );
}

// A linked instance belongs to the record the link opened:
// another record's open takes it out of the address.
function openPicked(id: string): void {
    putAddress(addressWithout(getHref(), 'instance'));
    void openRecord(id);
}

function rerenderRecords(): void {
    if (!recordState || !listEl || !picker) return;
    const presenter =
        new RecordListPresenter(recordState);
    if (badgesEl) {
        presenter.renderBadges(badgesEl);
    }
    const list = listEl;
    picker.repaintCards(() => presenter.renderList(list));
    picker.markOpen();
}

// A search narrows the list only, as a filter does.
function onSearch(text: string): void {
    if (!recordState) return;
    recordState = applyRecordSearch(recordState, text);
    rerenderRecords();
}

function onBadgeClick(e: MouseEvent): void {
    if (
        !recordState || !badgesEl || !listEl
    ) return;
    if (
        !(e.target instanceof HTMLElement)
    ) return;
    const badge = e.target
        .closest<HTMLElement>('[data-state]');
    if (!badge) return;
    const s = getRequiredAttribute(
        badge, 'data-state',
    );
    if (!isRecordState(s)) return;
    recordState = applyRecordFilterToggle(
        recordState, s,
    );
    rerenderRecords();
}
