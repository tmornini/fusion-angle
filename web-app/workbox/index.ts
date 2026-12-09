import {
    $, $$, $input, populateIcons, getRequiredAttribute,
} from '../app/dom.ts';
import {
    RequestError,
    HTTP_CONFLICT,
    HTTP_PRECONDITION_FAILED,
} from '../../shared/http-errors.ts';
import {
    html, setHtml, type SafeHtml,
} from '../app/safe-html.ts';
import { log } from '../app/logger.ts';
import { createPageAbort } from
    '../app/page-lifecycle.ts';
import { showToast } from '../app/toast.ts';
import {
    buildErrorState,
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import { extractErrorMessage } from
    '../app/error-helpers.ts';
import {
    ICON_SIZE,
    iconPlus,
    iconNoEntry,
    iconSearch,
} from '../app/icons.ts';
import { initDropdown } from '../app/dropdown.ts';
import {
    getFlowsForCreation,
    type NotReadyFlowEntry,
} from '../app/flow-publish.ts';
import {
    getCurrentHumanMember,
    isClaimedAndUnlapsed,
    subscribeWorkOrderChanges,
    type RequestContext,
    deleteWorkOrderClaim,
    putWorkOrderClaim,
    getWorkOrder,
    type WorkOrder,
    activeOrganization,
} from '../../client/index.ts';
import {
    projectClaimRolesForOrganization,
} from '../../api/authorization.ts';
import { sessionContext } from '../app/client.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import {
    createWorkOrderFromFlow,
} from '../app/work-order-creation.ts';
import {
    getInboxRows,
    queryInboxRows,
    type InboxRows,
} from '../app/workbox-inbox-rows.ts';
import {
    NO_PILL,
    buildInboxItems,
    buildInboxLists,
    NO_STEP_TIMES,
    type StepTimes,
    buildWorkboxPills,
    inboxSectionsOf,
    partitionInboxItems,
    pillFlowNamesOf,
    pressedAmong,
    samePill,
    workboxPillsOf,
    type InboxFilter,
    type InboxLists,
    type PressedPill,
} from '../app/presenters/index.ts';
import { getHref, putAddress } from
    '../app/adapters/location.ts';
import {
    addressWithout,
    itemAddress,
} from '../app/item-address.ts';
import { CardPicker } from '../app/card-picker.ts';
import {
    ListSelection, type MassAction,
} from '../app/list-selection.ts';
import {
    firstWorkOrder,
    nextWorkOrder,
} from '../app/workbox-next.ts';
import { WorkOrderBox, type Mover } from './work-order-box.ts';
import { WorkOrderChat } from './work-order-chat.ts';
import { claimantOf } from '../app/workbox-claimant.ts';
import {
    creationRefusalMessage,
} from '../app/workbox-refusal.ts';
import { getStepTimes } from '../app/workbox-step-times.ts';
import { QUERY_TEXT_MAX_LENGTH } from
    '../../shared/search-match.ts';

const { signal } = createPageAbort();

// The pause after the last keystroke before the search
// sends its QUERY.
const SEARCH_PAUSE_MS = 200;

const NO_FILTER: InboxFilter = { kind: 'none' };

// What the lists show: every work order from the last
// full GET (inboxRows), a QUERY's answer, or the error
// state of the read that failed.
type InboxView =
    | { readonly kind: 'all' }
    | {
        readonly kind: 'matched';
        readonly text: string;
        readonly rows: InboxRows;
    }
    | { readonly kind: 'failed' };

// The page's three regions — the pills, the lists, and the
// box that holds the open work order — the box itself, the
// chat under it, and the picker that hears the lists.
type WorkboxPage = {
    readonly pills: HTMLElement;
    readonly lists: HTMLElement;
    readonly box: HTMLElement;
    readonly workOrderBox: WorkOrderBox;
    readonly chat: WorkOrderChat;
    readonly picker: CardPicker;
};

let inboxRows: InboxRows | null = null;
let inboxView: InboxView = { kind: 'all' };
// Bumped by every keystroke and read: a read that
// finishes under an older number paints nothing.
let listsSequence = 0;
let searchTimer:
    ReturnType<typeof setTimeout> | undefined;
let currentMemberId: string | null = null;
// At most one pill is pressed; a reload starts with none.
let pressed: PressedPill = NO_PILL;
// The work order a transition sent on to a step that is
// not mine: the next lists read that paints opens the one
// after it. Any open or close clears it.
let sentOnId: string | null = null;
// The person changed which rows the lists draw: the next
// paint moves the box if that took its row away.
let listChanged = false;
// Each step's usual time, read once after the first lists
// paint; until it lands, rows are marked by fixed days.
let stepTimes: StepTimes = NO_STEP_TIMES;
// A work order sent on with no other row to go to: the page
// does not open it again until the person moves the box or
// the lists.
let passedOver: string | null = null;

// The page loader runs init once per document; its Try
// Again reloads the page.
export async function init(
    params?: Record<string, string>,
): Promise<void> {
    const pillsEl = $('#workbox-pills', document);
    const listsEl = $('#work-order-lists', document);
    const boxEl = $('#work-order-box', document);
    if (!pillsEl || !listsEl || !boxEl) return;
    const boxContentEl = $('#work-order-box-content', boxEl);
    const chatEl = $('#work-order-chat', document);
    if (!boxContentEl || !chatEl) return;
    const searchEl = $input('#workbox-search', document);
    if (!searchEl) return;
    searchEl.maxLength = QUERY_TEXT_MAX_LENGTH;
    populateIcons([
        [
            '#workbox-search-icon',
            iconSearch(ICON_SIZE.base, ''),
        ],
    ]);

    const ctx = sessionContext();
    
    const memberId = (await getCurrentHumanMember(ctx)).id;
    currentMemberId = memberId;
    // An organization admin releases any member's claim in
    // the box. Switching organizations loads the page again.
    const isAdmin = projectClaimRolesForOrganization(
        ctx.identity.roles,
        activeOrganization(ctx),
    ).includes('admin');
    // The box's events reach the page it belongs to.
    const workOrderBox = new WorkOrderBox(
        boxEl, boxContentEl, memberId, isAdmin, {
        opened: (id, by) => {
            onWorkOrderOpened(page, id, by);
        },
        claimMoved: (moved) => {
            onClaimMoved(page, moved);
        },
        claimRefused: () => {
            void refreshInboxLists(searchEl, page, ctx);
        },
        // The transition's bell rang before its answer
        // returned, so a lists read is already in flight;
        // whichever read paints next opens the one after it.
        sentOn: (id) => {
            sentOnId = id;
        },
    }, signal);
    // The chat follows the box: onWorkOrderOpened hands it
    // each open and close.
    const chat = new WorkOrderChat(chatEl, memberId, signal);
    const picker = new CardPicker({
        list: listsEl,
        panel: boxEl,
        cardAttribute: 'data-work-order-card',
        openId: () => workOrderBox.openId(),
        holdsInput: () =>
            workOrderBox.holdsEdits() || chat.holdsDraft(),
        // Opening never claims, and the box tells the page.
        pick: (id) => {
            workOrderBox.open(id, 'person');
        },
    }, signal);
    const page: WorkboxPage = {
        pills: pillsEl,
        lists: listsEl,
        box: boxEl,
        workOrderBox,
        chat,
        picker,
    };
    // Work orders are placed by their flows, not by hand: a
    // group claims or releases, and never moves.
    new ListSelection<WorkOrder>({
        list: listsEl,
        cardAttribute: 'data-work-order-card',
        noun: { one: 'work order', many: 'work orders' },
        openId: () => workOrderBox.openId(),
        itemsOf: listedWorkOrders,
        nameOf: wo => wo.flowGraph.name,
        actions: workOrderActions(page),
        save: null,
        reread: () => {
            void refreshInboxLists(searchEl, page, ctx);
            workOrderBox.reload();
        },
    }, signal);
    bindRegions(page, searchEl, ctx);
    // The address names the work order to open: a reload
    // keeps the box, and a link can name one.
    const openId = params?.id;
    if (openId !== undefined) {
        workOrderBox.open(openId, 'person');
    }
    const rowsPromise = getInboxRows(ctx);
    const sequence = listsSequence;
    bindSearchBox(searchEl, page, ctx);
    // Any work-order change, this tab's or another's,
    // refreshes the lists and re-reads the open work
    // order. Bound before any read lands, so the box never
    // paints, claims, or transitions unheard.
    subscribeWorkOrderChanges(() => {
        void refreshInboxLists(searchEl, page, ctx);
        workOrderBox.reload();
    });
    await Promise.all([
        renderInbox(
            page, ctx, sequence, rowsPromise, searchEl,
        ),
        initCreateDropdown(ctx, workOrderBox),
    ]);
}

// What the bar offers a group of work orders: the box's
// Claim and Release, under the box's own rule. A written
// claim moves its row as the box's does; one someone else
// holds is passed over.
function workOrderActions(
    page: WorkboxPage,
): readonly MassAction<WorkOrder>[] {
    return [
        {
            id: 'claim',
            label: 'Claim',
            done: 'Claimed',
            can: wo => !isArchived(wo)
                && !rowsOnHand().activeClaimsByWo.has(wo.id),
            why: 'claimed already, or complete',
            run: async wo => onClaimMoved(
                page,
                await putWorkOrderClaim(sessionContext(), wo),
            ),
            warning: null,
            passOver: heldByAnother,
            danger: false,
        },
        {
            id: 'release',
            label: 'Release',
            done: 'Released',
            can: wo => rowsOnHand().activeClaimsByWo
                .get(wo.id)?.memberId === requireCurrentMemberId(),
            why: 'not claimed by you',
            run: async wo => onClaimMoved(
                page,
                await deleteWorkOrderClaim(sessionContext(), wo),
            ),
            warning: null,
            passOver: heldByAnother,
            danger: false,
        },
    ];
}

// A claim taken since the lists were read answers 409, or
// 412 where the write named the head from before it: then
// the work order is read again to see who holds it.
async function heldByAnother(
    err: unknown, wo: WorkOrder,
): Promise<string | null> {
    if (!(err instanceof RequestError)) return null;
    const held = 'someone else holds it';
    if (err.status === HTTP_CONFLICT) return held;
    if (err.status !== HTTP_PRECONDITION_FAILED) return null;
    const { claim } = await getWorkOrder(sessionContext(), wo.id);
    return isClaimedAndUnlapsed(claim)
        && claim.memberId !== requireCurrentMemberId()
        ? held
        : null;
}

// The rows the lists draw from: a search's answer while
// one shows, else the last full read.
function rowsOnHand(): InboxRows {
    return inboxView.kind === 'matched'
        ? inboxView.rows
        : requireInboxRows();
}

function isArchived(wo: WorkOrder): boolean {
    return wo.flowGraph.nodes.some(
        node => node.id === wo.nodeId && node.isArchive,
    );
}

function listedWorkOrders(
    ids: readonly string[],
): readonly WorkOrder[] {
    if (inboxRows === null) return [];
    const workOrders = rowsOnHand().workOrders;
    return ids.flatMap(id =>
        workOrders.filter(wo => wo.id === id));
}

function bindRegions(
    page: WorkboxPage,
    searchEl: HTMLInputElement,
    ctx: RequestContext,
): void {
    page.pills.addEventListener('click', (e) => {
        onPillClick(e, page, searchEl, ctx);
    }, { signal });
}

function bindSearchBox(
    searchEl: HTMLInputElement,
    page: WorkboxPage,
    ctx: RequestContext,
): void {
    searchEl.addEventListener('input', () => {
        onSearchInput(searchEl, page, ctx);
    }, { signal });
    searchEl.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || searchEl.value === '') {
            return;
        }
        e.preventDefault();
        searchEl.value = '';
        onSearchInput(searchEl, page, ctx);
    }, { signal });
    // A box the browser restored on history navigation
    // searches as if typed.
    if (searchText(searchEl) !== '') {
        onSearchInput(searchEl, page, ctx);
    }
}

// An emptied box shows every work order at once; text
// waits for the pause, so one QUERY follows a burst of
// keystrokes.
function onSearchInput(
    searchEl: HTMLInputElement,
    page: WorkboxPage,
    ctx: RequestContext,
): void {
    listsSequence += 1;
    clearTimeout(searchTimer);
    onListChange();
    if (searchText(searchEl) === '') {
        void refreshInboxLists(searchEl, page, ctx);
        return;
    }
    searchTimer = setTimeout(() => {
        void refreshInboxLists(searchEl, page, ctx);
    }, SEARCH_PAUSE_MS);
}

function searchText(searchEl: HTMLInputElement): string {
    return searchEl.value.trim();
}

// Every list is built after init resolves the caller.
function requireCurrentMemberId(): string {
    if (currentMemberId === null) {
        throw new Error(
            'workbox: lists built before the caller'
            + ' resolved',
        );
    }
    return currentMemberId;
}

// Every paint follows a full read: the pills are its
// flows.
function requireInboxRows(): InboxRows {
    if (inboxRows === null) {
        throw new Error(
            'workbox: lists painted before the first read',
        );
    }
    return inboxRows;
}

function listsFrom(
    rows: InboxRows,
) {
    return buildInboxItems(
        rows.workOrders,
        rows.activeClaimsByWo,
        rows.currentMemberIds,
        claimantOf(sessionContext()),
    );
}

function matchedListsOf(rows: InboxRows): InboxLists {
    return partitionInboxItems(
        rows.workOrders,
        rows.activeClaimsByWo,
        rows.currentMemberIds,
        claimantOf(sessionContext()),
    );
}

function filterOf(view: InboxView): InboxFilter {
    return view.kind === 'matched'
        ? { kind: 'matched', text: view.text }
        : NO_FILTER;
}

// The first read takes the page's load arc: a skeleton,
// then the lists, or the failed state with Try Again.
async function renderInbox(
    page: WorkboxPage,
    ctx: RequestContext,
    sequence: number,
    rowsPromise: Promise<InboxRows>,
    searchEl: HTMLInputElement,
): Promise<void> {
    await loadInto({
        container: page.lists,
        skeleton: buildSkeleton('card-list', 4),
        fetch: () => rowsPromise,
        retry: () => {
            void refreshInboxLists(searchEl, page, ctx);
        },
        onData: (rows) => {
            if (sequence !== listsSequence) return;
            inboxRows = rows;
            inboxView = { kind: 'all' };
            paintInbox(page, false);
            void loadStepTimes(page, ctx, rows);
        },
    });
}

// The steps the drawn open rows sit at take their usual
// time from every work order in their flows; a failed read
// leaves the fixed days in place and says why in the log.
async function loadStepTimes(
    page: WorkboxPage,
    ctx: RequestContext,
    rows: InboxRows,
): Promise<void> {
    const lists = listsFrom(rows);
    const nodeIds = new Set<string>();
    for (const item of [...lists.claimed, ...lists.available]) {
        if (item.kind === 'placed' && !item.completed) {
            nodeIds.add(item.nodeId);
        }
    }
    let known: StepTimes;
    try {
        known = {
            kind: 'known',
            byNode: await getStepTimes(
                ctx, rows.workOrders, nodeIds, Date.now(),
            ),
        };
    } catch (err) {
        log.warn('step times unreadable', 'workbox', err);
        return;
    }
    if (signal.aborted) return;
    stepTimes = known;
    if (inboxView.kind === 'failed') return;
    paintInbox(page, false);
}

// The box decides the read: empty, today's GET; text, its
// QUERY. Each read takes the next sequence number, so only
// the newest paints, and only a read that paints becomes
// the rows on hand.
async function refreshInboxLists(
    searchEl: HTMLInputElement,
    page: WorkboxPage,
    ctx: RequestContext,
): Promise<void> {
    listsSequence += 1;
    const sequence = listsSequence;
    const text = searchText(searchEl);
    const retry = () => {
        void refreshInboxLists(searchEl, page, ctx);
    };
    if (text === '') {
        await showAllLists(page, ctx, sequence, retry);
        return;
    }
    await showMatchedLists(page, ctx, sequence, text, retry);
}

async function showAllLists(
    page: WorkboxPage,
    ctx: RequestContext,
    sequence: number,
    retry: () => void,
): Promise<void> {
    let rows: InboxRows;
    try {
        rows = await getInboxRows(ctx);
    } catch (err) {
        if (sequence !== listsSequence) return;
        log.error('inbox read failed', 'workbox', err);
        inboxView = { kind: 'failed' };
        paintListsError(page.lists, err, retry);
        closeAfterSendOn(page);
        return;
    }
    if (sequence !== listsSequence) return;
    inboxRows = rows;
    inboxView = { kind: 'all' };
    paintInbox(page, false);
    openAfterSendOn(page);
}

// The answer's members are the last full GET's, read
// first when no GET has landed yet.
async function showMatchedLists(
    page: WorkboxPage,
    ctx: RequestContext,
    sequence: number,
    text: string,
    retry: () => void,
): Promise<void> {
    let all: InboxRows;
    let rows: InboxRows;
    try {
        all = inboxRows ?? await getInboxRows(ctx);
        rows = await queryInboxRows(
            ctx, text, all.memberMap, all.currentMemberIds,
        );
    } catch (err) {
        if (sequence !== listsSequence) return;
        log.error('inbox search failed', 'workbox', err);
        inboxView = { kind: 'failed' };
        paintListsError(page.lists, err, retry);
        closeAfterSendOn(page);
        return;
    }
    if (sequence !== listsSequence) return;
    inboxRows = all;
    inboxView = { kind: 'matched', text, rows };
    paintInbox(page, false);
    openAfterSendOn(page);
}

// The page's failed-load treatment: never the unfiltered
// lists standing in for a failed search.
function paintListsError(
    listsEl: HTMLElement,
    err: unknown,
    retry: () => void,
): void {
    setHtml(listsEl, buildErrorState(
        extractErrorMessage(
            err,
            'An unexpected error occurred.'
            + ' Please try again.',
        ),
        'Try Again',
    ));
    $('[data-retry-btn]', listsEl)
        ?.addEventListener('click', retry);
}

// One pass over the rows on hand gives the pills their
// numbers and the lists what the pressed pill draws. The
// pills are the last full read's flows, so a search moves
// none of them. One drawn row stays open in the box;
// releasedAway says a release just took the open one.
function paintInbox(
    page: WorkboxPage,
    releasedAway: boolean,
): void {
    const openId = page.workOrderBox.openId();
    const wasDrawn = openId !== null
        && isDrawn(page.lists, openId);
    const full = listsFrom(requireInboxRows());
    const flowNames = pillFlowNamesOf(full);
    pressed = pressedAmong(pressed, flowNames);
    const lists = listsOnHand(full);
    paintPills(
        page.pills,
        buildWorkboxPills(
            workboxPillsOf(flowNames, lists), pressed,
        ),
    );
    const content = buildInboxLists(
        inboxSectionsOf(lists, pressed),
        filterOf(inboxView),
        pressed,
        stepTimes,
    );
    page.picker.repaintCards(() => {
        setHtml(page.lists, content);
    });
    const taken = releasedAway || (listChanged && wasDrawn);
    listChanged = false;
    keepOneOpen(page, taken, releasedAway);
    page.picker.markOpen();
}

// A pill or a search: the person's own change to the lists.
function onListChange(): void {
    listChanged = true;
    passedOver = null;
}

function isDrawn(listsEl: HTMLElement, id: string): boolean {
    return $$('[data-work-order-card]', listsEl).some(
        (card) =>
            card.getAttribute('data-work-order-card') === id,
    );
}

// One drawn row is always open. An empty box takes the
// first. A box whose row the person took away moves to
// the first, or empties when there is none. It stays on
// typed values (a release drops them anyway), on a chat
// draft (a release keeps it: it belongs to no claim), on
// a row a link opened, and on one another member's move
// took. After a send-on the page picks.
function keepOneOpen(
    page: WorkboxPage,
    taken: boolean,
    released: boolean,
): void {
    if (sentOnId !== null) return;
    const box = page.workOrderBox;
    const openId = box.openId();
    if (
        openId !== null
        && (!taken
            || isDrawn(page.lists, openId)
            || (!released && box.holdsEdits())
            || page.chat.holdsDraft())
    ) {
        return;
    }
    const first = firstWorkOrder(drawnSections(), passedOver);
    if (first !== null) {
        box.open(first, 'page');
    } else if (openId !== null) {
        box.close('page');
    }
}

// The lists as the left box draws them now.
function drawnSections() {
    return inboxSectionsOf(
        listsOnHand(listsFrom(requireInboxRows())), pressed,
    );
}

// The lists the rows on hand give before any pill narrows
// them: the full read's, or the search's answer.
function listsOnHand(full: InboxLists): InboxLists {
    return inboxView.kind === 'matched'
        ? matchedListsOf(inboxView.rows)
        : full;
}

// After a send-on, once the lists have refreshed and
// painted: the topmost row as just drawn opens, never the
// one sent on; with none, the box closes. A chat draft
// keeps the box on the one sent on, read afresh.
function openAfterSendOn(page: WorkboxPage): void {
    if (sentOnId === null) return;
    const sent = sentOnId;
    sentOnId = null;
    if (page.chat.holdsDraft()) {
        page.workOrderBox.open(sent, 'person');
        return;
    }
    const next = nextWorkOrder(drawnSections(), sent);
    if (next.kind === 'open') {
        page.workOrderBox.open(next.id, 'person');
    } else {
        closeSentOn(page, sent);
    }
}

// A refresh that failed has no row to open: the box
// closes, or with a chat draft reopens the one sent on.
function closeAfterSendOn(page: WorkboxPage): void {
    if (sentOnId === null) return;
    const sent = sentOnId;
    sentOnId = null;
    if (page.chat.holdsDraft()) {
        page.workOrderBox.open(sent, 'person');
        return;
    }
    closeSentOn(page, sent);
}

// Closing is the person's transition landing, so a phone
// returns to the lists.
function closeSentOn(page: WorkboxPage, sent: string): void {
    page.workOrderBox.close('person');
    passedOver = sent;
}

// A repaint replaces the pill buttons: the one that held
// focus hands it to the pill that takes its place.
function paintPills(
    pillsEl: HTMLElement,
    content: SafeHtml,
): void {
    const active = document.activeElement;
    const held = active instanceof Element
        ? active.closest('[data-workbox-pill]')
        : null;
    const heldPill = held !== null && pillsEl.contains(held)
        ? pillOf(held)
        : null;
    setHtml(pillsEl, content);
    if (heldPill === null) return;
    $$('[data-workbox-pill]', pillsEl)
        .find((el) => samePill(pillOf(el), heldPill))
        ?.focus({ preventScroll: true });
}

function pillOf(el: Element): PressedPill {
    const kind = getRequiredAttribute(el, 'data-workbox-pill');
    if (kind === 'claimed') return { kind: 'claimed' };
    if (kind === 'archivedByMe') return { kind: 'archivedByMe' };
    if (kind === 'flow') {
        return {
            kind: 'flow',
            flowName: getRequiredAttribute(el, 'data-flow-name'),
        };
    }
    throw new Error('workbox: unknown pill ' + kind);
}

// Pressing the pressed pill clears the filter. A pill
// repaints the pills and the lists; the box moves only if
// the pill took its row away.
function onPillClick(
    e: MouseEvent,
    page: WorkboxPage,
    searchEl: HTMLInputElement,
    ctx: RequestContext,
): void {
    if (!(e.target instanceof Element)) return;
    const pill = e.target.closest('[data-workbox-pill]');
    if (!pill) return;
    const next = pillOf(pill);
    pressed = samePill(next, pressed) ? NO_PILL : next;
    onListChange();
    // A failed read has no rows to narrow: the pill runs
    // it again.
    if (inboxView.kind === 'failed') {
        void refreshInboxLists(searchEl, page, ctx);
        return;
    }
    paintInbox(page, false);
}

// The open work order marks its row. The address names the
// one the person opened; on a phone their open scrolls to
// the box, and their transition's close back to the lists.
function onWorkOrderOpened(
    page: WorkboxPage,
    id: string | null,
    by: Mover,
): void {
    // An open the person makes while the box waits to move
    // on is the move: nothing opens after it.
    sentOnId = null;
    if (by === 'person') passedOver = null;
    putAddress(
        by === 'person' && id !== null
            ? itemAddress(getHref(), id)
            : addressWithout(getHref(), 'id'),
    );
    page.picker.markOpen();
    page.chat.follow(id);
    if (by === 'person' && page.picker.panelIsUnder()) {
        (id === null ? page.lists : page.box)
            .scrollIntoView({ block: 'start' });
    }
}

// A claim or release the box landed moves its row now,
// from the head the write answered. Before the first read
// lands there is no list to move it in, and a failed read
// keeps its error; the write's bell has started a read
// either way.
function onClaimMoved(
    page: WorkboxPage,
    moved: WorkOrder,
): void {
    latchMoved(moved);
    if (inboxRows === null || inboxView.kind === 'failed') {
        return;
    }
    // Claimed by Me draws no released row. The bell's read
    // may already have repainted without it.
    const releasedAway = pressed.kind === 'claimed'
        && !isClaimedAndUnlapsed(moved.claim)
        && moved.id === page.workOrderBox.openId();
    paintInbox(page, releasedAway);
}

function latchMovedWorkOrder(
    rows: InboxRows,
    moved: WorkOrder,
): InboxRows {
    const workOrders = rows.workOrders.map(
        wo => wo.id === moved.id ? moved : wo,
    );
    const activeClaimsByWo = new Map(
        rows.activeClaimsByWo,
    );
    if (isClaimedAndUnlapsed(moved.claim)) {
        activeClaimsByWo.set(moved.id, {
            memberId: moved.claim.memberId,
            at: moved.claim.at,
        });
    } else {
        activeClaimsByWo.delete(moved.id);
    }
    return {
        ...rows,
        workOrders,
        activeClaimsByWo,
    };
}

// The moved head replaces its stale twin in the last GET
// and in the answer, so its row moves at once.
function latchMoved(moved: WorkOrder): void {
    if (inboxRows !== null) {
        inboxRows = latchMovedWorkOrder(inboxRows, moved);
    }
    if (inboxView.kind === 'matched') {
        inboxView = {
            ...inboxView,
            rows: latchMovedWorkOrder(
                inboxView.rows, moved,
            ),
        };
    }
}

// The new work order opens in the box; its bell refreshes
// the lists.
async function createWorkOrderForFlow(
    flowId: string,
    ctx: RequestContext,
    box: WorkOrderBox,
): Promise<void> {
    const workOrderId =
        generateIdentifier();
    const flowLinkId =
        generateIdentifier();
    try {
        await createWorkOrderFromFlow(ctx, {
            workOrderId,
            flowLinkId,
            flowId,
        });
    } catch (err) {
        log.error(
            'work order creation failed',
            'workbox', err,
        );
        showToast(creationRefusalMessage(err), 'error');
        return;
    }
    showToast(
        'Work order created', 'success',
    );
    box.openNew(workOrderId);
}

async function initCreateDropdown(
    ctx: RequestContext,
    box: WorkOrderBox,
): Promise<void> {
    populateIcons([
        [
            '#create-work-order-btn-icon',
            iconPlus(ICON_SIZE.base, ''),
        ],
    ]);

    const dropdownEl = $(
        '#create-work-order-dropdown',
        document,
    );
    if (!dropdownEl) return;

    const { ready, notReady } =
        await getFlowsForCreation(ctx);

    if (ready.length === 0 && notReady.length === 0) {
        setHtml(dropdownEl, html`<div
            class="dropdown-empty"
        >No flows available</div>`);
    } else {
        const readySection =
            ready.length > 0
                ? html`<div
                        class="dropdown-section-label"
                    >READY</div>${ready.map(
                        f => html`<button
                            class="dropdown-item"
                            data-flow-id="${f.id}"
                        >${f.name}</button>`,
                    )}`
                : html``;
        const notReadySection =
            notReady.length > 0
                ? html`<div
                        class="dropdown-section-label"
                    >NOT READY</div>${
                        notReady.map(buildNotReadyRow)
                    }`
                : html``;
        setHtml(
            dropdownEl,
            html`${readySection}${notReadySection}`,
        );
    }

    initDropdown(
        'create-work-order-btn',
        'create-work-order-dropdown',
    );

    dropdownEl.addEventListener(
        'click',
        e => onDropdownClick(e, dropdownEl, ctx, box),
        { signal },
    );
}

function buildNotReadyRow(f: NotReadyFlowEntry) {
    const subtitle = f.problemCount === 1
        ? '1 node needs attention'
        : `${f.problemCount} nodes need attention`;
    return html`<div
        class="dropdown-item-disabled"
        aria-disabled="true"
    ><span
        class="not-ready-icon"
    >${iconNoEntry(ICON_SIZE.base, '')}</span><span
        class="not-ready-body"
    ><span
        class="not-ready-name"
    >${f.name}</span><span
        class="not-ready-subtitle"
    >${subtitle}</span></span></div>`;
}

function onDropdownClick(
    e: MouseEvent,
    dropdownEl: HTMLElement,
    ctx: RequestContext,
    box: WorkOrderBox,
): void {
    if (
        !(e.target instanceof Element)
    ) return;
    const item = e.target.closest<HTMLElement>(
        '[data-flow-id]',
    );
    if (!item) return;
    const flowId = item.getAttribute(
        'data-flow-id',
    );
    if (!flowId) return;
    dropdownEl.classList.add('hidden');
    void createWorkOrderForFlow(flowId, ctx, box);
}
