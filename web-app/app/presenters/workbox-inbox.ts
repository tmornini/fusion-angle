import {
    html, SafeHtml,
    trusted, escapeForHtml,
} from '../safe-html.ts';
import { DISPLAY_ABSENT } from '../format.ts';
import { idLabel } from './id-label.ts';
import { mutedEmptyNote } from './empty-note.ts';
import { buildPageUrl } from '../navigation.ts';
import {
    type WorkOrder,
} from '../../../client/index.ts';
import {
    SECONDS_PER_DAY,
    MS_PER_SECOND,
} from '../../../shared/types.ts';
import type { Id } from '../../../shared/types.ts';
import {
    type Claimant,
    mayClaim,
} from '../../../shared/step-claimants.ts';
import type { PressedPill } from './workbox-pills.ts';
import { formatMinAscending } from '../duration-units.ts';
import { FLOW_STATS_WINDOW_DAYS } from '../flow-stats-aggregate.ts';
import type { StepTime } from '../workbox-step-times.ts';

const DAY_MS = SECONDS_PER_DAY * MS_PER_SECOND;

function relativeTime(iso: string): string {
    const ms = Date.now()
        - new Date(iso).getTime();
    const sec = Math.floor(ms / 1000);
    const min = Math.floor(sec / 60);
    const hr = Math.floor(min / 60);
    const d = Math.floor(ms / DAY_MS);
    if (d > 0) return d + 'd ago';
    if (hr > 0) return hr + 'h ago';
    if (min > 0) return min + 'm ago';
    return 'just now';
}

// Whole days without a transition after which a row is
// marked when its step has too little history to compare.
export const WAIT_WARNING_DAYS = 14;
export const WAIT_DANGER_DAYS = 30;

// A step's usual time speaks once it has this many visits
// in the stats window; below that the fixed days stand in.
export const MIN_STEP_VISITS = 10;

// The design system's levels: a row waits at normal, slower
// than usual at warning, much slower at danger.
export type WaitLevel = 'normal' | 'warning' | 'danger';

// What the page knows of each step's usual time: nothing
// yet, or the times by node.
export type StepTimes =
    | { readonly kind: 'unknown' }
    | {
        readonly kind: 'known';
        readonly byNode: ReadonlyMap<Id, StepTime>;
    };

export const NO_STEP_TIMES: StepTimes = { kind: 'unknown' };

export function levelForWait(
    lastTransitionedAt: string,
    nowMs: number,
): WaitLevel {
    const days = Math.floor(
        (nowMs - new Date(lastTransitionedAt).getTime())
        / DAY_MS,
    );
    if (days >= WAIT_DANGER_DAYS) return 'danger';
    if (days >= WAIT_WARNING_DAYS) return 'warning';
    return 'normal';
}

// Slower than usual past one standard deviation over the
// step's mean time; much slower past two.
export function levelForStepWait(
    lastTransitionedAt: string,
    nowMs: number,
    time: StepTime,
): WaitLevel {
    const waited =
        (nowMs - Date.parse(lastTransitionedAt)) / MS_PER_SECOND;
    if (waited > time.meanSeconds + 2 * time.sdSeconds) {
        return 'danger';
    }
    if (waited > time.meanSeconds + time.sdSeconds) {
        return 'warning';
    }
    return 'normal';
}

interface PlacedInboxItem {
    kind: 'placed';
    id: string;
    flowName: string;
    nodeId: Id;
    stateName: string;
    transitionerName: string | null;
    claimedByName: string | null;
    lastTransitionedAt: string | null;
    completed: boolean;
    taskInstructions: string;
}

// A row's wait and what it was measured against; complete
// work, and work with no move on record, waits on no one.
type Wait =
    | { readonly kind: 'unmeasured' }
    | {
        readonly kind: 'measured';
        readonly level: WaitLevel;
        readonly basis: string;
    };

const UNMEASURED: Wait = { kind: 'unmeasured' };

const FIXED_DAYS =
    `${WAIT_WARNING_DAYS} and ${WAIT_DANGER_DAYS} days`;

function waitOf(
    item: InboxItem,
    nowMs: number,
    stepTimes: StepTimes,
): Wait {
    const at = item.lastTransitionedAt;
    if (at === null) return UNMEASURED;
    if (item.kind === 'placed' && item.completed) {
        return UNMEASURED;
    }
    const time = item.kind === 'placed'
        && stepTimes.kind === 'known'
        ? stepTimes.byNode.get(item.nodeId)
        : undefined;
    if (time !== undefined && time.visits >= MIN_STEP_VISITS) {
        return {
            kind: 'measured',
            level: levelForStepWait(at, nowMs, time),
            basis: `Usual time at ${time.stepName}: `
                + formatMinAscending(time.meanSeconds),
        };
    }
    return {
        kind: 'measured',
        level: levelForWait(at, nowMs),
        basis: item.kind === 'placed'
            && stepTimes.kind === 'known'
            ? `Too little history at ${item.stateName}`
                + ` to compare: marked after ${FIXED_DAYS}`
            : `Marked after ${FIXED_DAYS} without a move`,
    };
}

function levelForRow(wait: Wait): WaitLevel {
    return wait.kind === 'measured' ? wait.level : 'normal';
}

// The key above the lists: what each row tint means.
const WAIT_LEGEND: readonly {
    readonly level: Exclude<WaitLevel, 'normal'>;
    readonly text: string;
}[] = [
    { level: 'danger', text: 'Much slower than usual' },
    { level: 'warning', text: 'Slower than usual' },
];

// The legend stays one line so the lists stay high; its
// tooltip gives the whole rule.
const WAIT_LEGEND_RULE =
    'Compared with each step\'s usual time over the last'
    + ` ${FLOW_STATS_WINDOW_DAYS} days. A step with under`
    + ` ${MIN_STEP_VISITS} visits uses ${FIXED_DAYS}.`;

// The age's tooltip names what the row is compared with,
// and a marked row says how it compares, in words.
function waitNoteOf(
    wait: Wait,
    age: string,
    ageClass: string,
): SafeHtml {
    if (wait.kind === 'unmeasured') {
        return html`<span class="${ageClass}">${age}</span>`;
    }
    const legend = WAIT_LEGEND.find(
        (key) => key.level === wait.level,
    );
    return html`<span class="${ageClass}"
        title="${wait.basis}">${age}</span>${
        legend === undefined
            ? html``
            : html`<span class="sr-only">${legend.text}</span>`
    }`;
}

// A head whose node its flow graph no longer holds: it has
// no state to name, no completion, and no instructions.
interface UnplacedInboxItem {
    kind: 'unplaced';
    id: string;
    flowName: string;
    transitionerName: string | null;
    claimedByName: string | null;
    lastTransitionedAt: string | null;
}

export type InboxItem = PlacedInboxItem | UnplacedInboxItem;

export type InboxListKind =
    | 'available'
    | 'claimed'
    | 'archivedByMe';

const EMPTY_COPY: Record<InboxListKind, string> = {
    available: 'No work orders available to me',
    claimed: 'No work orders claimed by me',
    archivedByMe: 'No work orders archived by me',
};

const LIST_TITLE: Record<InboxListKind, string> = {
    available: 'Work Orders available to me',
    claimed: 'Work Orders claimed by me',
    archivedByMe: 'Work Orders archived by me',
};

const LIST_ID: Record<InboxListKind, string> = {
    available: 'available-list',
    claimed: 'claimed-list',
    archivedByMe: 'archived-list',
};

// What narrows a painted list: nothing, or the search
// text whose QUERY answer the list holds.
export type InboxFilter =
    | { readonly kind: 'none' }
    | { readonly kind: 'matched'; readonly text: string };

export interface InboxLists {
    available: InboxItem[];
    claimed: InboxItem[];
    archivedByMe: InboxItem[];
}

// A work order's claim that is live now: the head's claim,
// judged against its expiresAt by the page that reads the
// twin. The inbox lists this member's live claims and omits
// another member's; no row names a claimant.
export interface ActiveClaim {
    memberId: Id;
    at: string;
}

// One headed list the left box draws: which list, and the
// rows the pressed pill leaves in it.
export interface InboxSection {
    readonly kind: InboxListKind;
    readonly items: readonly InboxItem[];
}

// Static: no data-work-order-card and no link, so the page
// never opens it in the box, which could not place it.
function buildUnplacedRow(
    item: UnplacedInboxItem,
    wait: Wait,
): SafeHtml {
    return html`
        <div class="list-detail-row workbox-row"
            data-level="${levelForRow(wait)}">
            <div class="flex items-start gap-3">
                <div class="flex-fill min-w-0">
                    <h3 class="list-detail-row-title truncate">${
                        item.flowName
                    }</h3>
                    <div class="list-detail-row-badges">
                        <span
                            class="badge badge-warning text-xs"
                            >State unknown</span>
                    </div>
                    <p class="list-detail-row-meta truncate">${
                        idLabel('Work order', item.id)
                    }</p>
                </div>
                ${waitNoteOf(
                    wait,
                    item.lastTransitionedAt
                        ? relativeTime(
                            item.lastTransitionedAt,
                        )
                        : DISPLAY_ABSENT,
                    'list-detail-row-aside inbox-age',
                )}
            </div>
        </div>`;
}

// A row: its title links to its work order, its state
// badge and age below.
function buildInboxRow(
    item: InboxItem,
    nowMs: number,
    stepTimes: StepTimes,
): SafeHtml {
    const wait = waitOf(item, nowMs, stepTimes);
    if (item.kind === 'unplaced')
        return buildUnplacedRow(item, wait);
    const titleAttr = item.taskInstructions
        ? trusted(' title="'
            + escapeForHtml(
                item.taskInstructions,
            )
            + '"')
        : trusted('');
    const badge = item.completed
        ? html`<span
            class="badge badge-success text-xs"
            >Complete</span>`
        : html`<span
            class="badge badge-info text-xs"${
            titleAttr}
            >${item.stateName}</span>`;
    const age = item.lastTransitionedAt
        ? relativeTime(item.lastTransitionedAt)
        : DISPLAY_ABSENT;
    return html`
    <div
        class="list-detail-row cursor-pointer workbox-row"
        data-level="${levelForRow(wait)}"
        data-work-order-card="${item.id}">
        <div class="flex items-start gap-3">
            <div class="flex-fill min-w-0">
                <h3 class="list-detail-row-title truncate">
                    <a href="${
                        buildPageUrl('workbox', { id: item.id })
                    }" aria-label="${item.flowName}, work order ${
                        item.id
                    }">${item.flowName}</a>
                </h3>
                <div class="list-detail-row-badges">${badge}</div>
                <p class="list-detail-row-meta truncate">${
                    idLabel('Work order', item.id)
                }</p>
            </div>
            ${waitNoteOf(
                wait, age,
                'list-detail-row-aside inbox-age text-muted',
            )}
        </div>
    </div>`;
}

// What the left box draws for the pressed pill: both
// lists, claimed first; the claimed list alone; the
// archive alone; or both lists narrowed to one flow.
export function inboxSectionsOf(
    lists: InboxLists,
    pressed: PressedPill,
): InboxSection[] {
    if (pressed.kind === 'claimed') {
        return [{ kind: 'claimed', items: lists.claimed }];
    }
    if (pressed.kind === 'archivedByMe') {
        return [{
            kind: 'archivedByMe', items: lists.archivedByMe,
        }];
    }
    if (pressed.kind === 'flow') {
        return [
            {
                kind: 'claimed',
                items: inFlow(lists.claimed, pressed.flowName),
            },
            {
                kind: 'available',
                items: inFlow(
                    lists.available, pressed.flowName,
                ),
            },
        ];
    }
    return [
        { kind: 'claimed', items: lists.claimed },
        { kind: 'available', items: lists.available },
    ];
}

function inFlow(
    items: readonly InboxItem[],
    flowName: string,
): InboxItem[] {
    return items.filter((item) => item.flowName === flowName);
}

// The headed lists; an empty one keeps its heading and
// says so. The legend names what the rows are compared
// with.
export function buildInboxLists(
    sections: readonly InboxSection[],
    filter: InboxFilter,
    pressed: PressedPill,
    stepTimes: StepTimes,
): SafeHtml {
    return html`<ul class="workbox-legend"
        aria-label="Row colors"
        title="${WAIT_LEGEND_RULE}"
        data-step-times="${stepTimes.kind}">${
        WAIT_LEGEND.map((key) => html`<li
        data-level="${key.level}">${key.text}</li>`)}</ul>${
        sections.map(
            (section) => buildInboxSection(
                section, filter, pressed, stepTimes,
            ),
        )}`;
}

function buildInboxSection(
    section: InboxSection,
    filter: InboxFilter,
    pressed: PressedPill,
    stepTimes: StepTimes,
): SafeHtml {
    const rows = section.items.length === 0
        ? mutedEmptyNote(
            emptyCopyOf(section.kind, filter, pressed),
        )
        : html`${section.items.map(
            (item) => buildInboxRow(item, Date.now(), stepTimes),
        )}`;
    return html`<h2 class="${
        'list-detail-group workbox-section-title'
    }" data-section="${section.kind}">${
        LIST_TITLE[section.kind]
    } <span class="text-muted">${section.items.length}</span></h2>
    <div
        id="${LIST_ID[section.kind]}"
        class="flex flex-col gap-2 mt-2"
        data-inbox-list="${section.kind}">${rows}</div>`;
}

// A search's empty line names its text; under a flow pill
// a list's own line names the flow.
function emptyCopyOf(
    kind: InboxListKind,
    filter: InboxFilter,
    pressed: PressedPill,
): string {
    if (filter.kind === 'matched') {
        return 'No work orders match “' + filter.text + '”';
    }
    if (pressed.kind === 'flow') {
        return EMPTY_COPY[kind] + ' in ' + pressed.flowName;
    }
    return EMPTY_COPY[kind];
}

function archiveNode(
    wo: WorkOrder,
): boolean {
    const node = wo.flowGraph.nodes.find(
        n => n.id === wo.nodeId,
    );
    return node?.isArchive === true;
}

function toItem(wo: WorkOrder): InboxItem {
    const fg = wo.flowGraph;
    const curNode = fg.nodes.find(
        n => n.id === wo.nodeId,
    );
    const row = {
        id: wo.id,
        flowName: fg.name,
        transitionerName: null as string | null,
        claimedByName: null as string | null,
        lastTransitionedAt: wo.transition.at,
    };
    return curNode
        ? {
            kind: 'placed',
            ...row,
            nodeId: curNode.id,
            stateName: curNode.name,
            completed: curNode.isArchive,
            taskInstructions:
                curNode.taskInstructions,
        }
        : { kind: 'unplaced', ...row };
}

function byAtAsc(
    a: InboxItem, b: InboxItem,
): number {
    return (a.lastTransitionedAt ?? '')
        .localeCompare(
            b.lastTransitionedAt ?? '',
        );
}

function byAtDesc(
    a: InboxItem, b: InboxItem,
): number {
    return byAtAsc(b, a);
}

// Each work order into the list its membership rules name,
// in the order given: a QUERY answer keeps its best match
// first. An unclaimed work order is available only where
// the rule lets the claimant claim it.
export function partitionInboxItems(
    workOrders: readonly WorkOrder[],
    activeClaimsByWo:
        ReadonlyMap<Id, ActiveClaim>,
    currentMemberIds: ReadonlySet<Id>,
    claimant: Claimant,
): InboxLists {
    const available: InboxItem[] = [];
    const claimed: InboxItem[] = [];
    const archivedByMe: InboxItem[] = [];
    for (const wo of workOrders) {
        if (archiveNode(wo)) {
            if (
                wo.transition.memberId
                    === claimant.identityId
            ) {
                archivedByMe.push(toItem(wo));
            }
            continue;
        }
        const live = activeClaimsByWo.get(wo.id);
        if (live) {
            if (live.memberId === claimant.identityId) {
                claimed.push(toItem(wo));
            }
            continue;
        }
        if (mayClaim(
            wo.flowGraph.nodes, wo.nodeId,
            currentMemberIds, claimant,
        )) {
            available.push(toItem(wo));
        }
    }
    return { available, claimed, archivedByMe };
}

export function buildInboxItems(
    workOrders: readonly WorkOrder[],
    activeClaimsByWo:
        ReadonlyMap<Id, ActiveClaim>,
    currentMemberIds: ReadonlySet<Id>,
    claimant: Claimant,
): InboxLists {
    const lists = partitionInboxItems(
        workOrders, activeClaimsByWo,
        currentMemberIds, claimant,
    );
    return {
        available: lists.available.toSorted(byAtAsc),
        claimed: lists.claimed.toSorted(byAtAsc),
        archivedByMe:
            lists.archivedByMe.toSorted(byAtDesc),
    };
}
