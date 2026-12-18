import {
    $, $required, getRequiredAttribute,
    populateIcons,
} from '../app/dom.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import { html, setHtml } from '../app/safe-html.ts';
import { reportFault } from '../app/error-helpers.ts';
import {
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import { subscribeOnce } from '../../client/channels.ts';
import { handlePageLoadError } from '../app/page-loader.ts';
import {
    ICON_SIZE,
    iconPlus, iconLightbulb,
} from '../app/icons.ts';
import { navigateTo } from '../app/navigation.ts';
import { getHref, putAddress } from
    '../app/adapters/location.ts';
import { itemAddress } from '../app/item-address.ts';
import { CardPicker, repaintPanel } from
    '../app/card-picker.ts';
import {
    initIdeaPanel,
    openIdea,
    openIdeaId,
    ideaIsEditing,
    leaveIdea,
    reloadIdea,
    ringIdeaPanel,
} from './idea-panel.ts';
import {
    getIdeas,
    getIdeaSubmissions,
    ideaOf,
    postIdeaStateChange,
    putIdea,
    subscribeIdeaChanges,
    type IdeaSubmission,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import {
    isIdeaState, documentFieldsOf, type Idea,
} from '../../shared/types.ts';
import {
    IdeaListPresenter,
    buildInitialIdeaListState,
    applyIdeaListUpdate,
    applyIdeaFilterToggle,
    applyIdeaSearch,
    applyIdeaSubmission,
    buildIdeaReadinessSlot,
    buildIdeaSubmitterSlot,
    type IdeaListState,
} from '../app/presenters/index.ts';
import {
    initDragReorder,
} from '../app/drag-reorder.ts';
import { bindListSearch } from '../app/list-search.ts';
import {
    ListSelection, type MassAction,
} from '../app/list-selection.ts';

const { signal } = createPageAbort();

let ideaState: IdeaListState | null = null;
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
    $('#create-idea-btn', document)
        ?.addEventListener(
            'click',
            () => navigateTo('idea-create'),
            { signal },
        );
    await load(params);
}

// The page's reads, which Try Again and the first idea of an
// empty list run again; what init binds stays bound once.
async function load(
    params?: Record<string, string>,
): Promise<void> {
    const teamListEl = $required(
        '#ideas-list', document,
    );
    const panel = $required('#idea-panel', document);
    // The named idea's read, so the page is ready once both
    // sides have painted.
    let opened: Promise<void> = Promise.resolve();

    const ctx = sessionContext();
    await loadInto({
        container: teamListEl,
        skeleton: buildSkeleton('card-list', 4),
        fetch: () => getIdeas(ctx),
        retry: () => load(params),
        emptyState: {
            icon: iconLightbulb(ICON_SIZE['2xl'], ''),
            title: 'No Ideas Yet',
            description:
                'Start innovating by creating'
                + ' your first idea.',
            action: {
                label: html`${iconPlus(ICON_SIZE.base, '')}
                    Create your first idea`,
                href: 'create.html',
            },
            onEmpty: () => {
                panel.classList.add('hidden');
                $(
                    '#create-idea-btn', document,
                )?.classList.add('hidden');
                // The first idea change, this tab's
                // write or a ring, reads the list again.
                subscribeOnce(
                    subscribeIdeaChanges, () => load(),
                    err => handlePageLoadError(
                        'ideas', err,
                    ),
                );
            },
        },
        onData: ideas => {
            opened = onIdeasLoaded(
                ideas, teamListEl, panel, params,
            );
        },
    });

    await opened;
}

// Each card's submission lands on its own read after the
// list paints; an idea already holding one keeps it.
function fillSubmissions(ideas: readonly Idea[]): void {
    if (!ideaState) return;
    const known = ideaState.submissions;
    const ctx = sessionContext();
    const pending = getIdeaSubmissions(
        ctx,
        ideas.map(idea => idea.idForLink())
            .filter(id => !known.has(id)),
    );
    let faulted = false;
    for (const [id, submission] of pending) {
        submission.then(
            settled => {
                if (!ideaState) return;
                ideaState = applyIdeaSubmission(
                    ideaState, id, settled,
                );
                paintSubmission(id, settled);
            },
            err => {
                if (faulted) return;
                faulted = true;
                reportFault(
                    ctx, 'Failed to load idea submissions', err,
                );
            },
        );
    }
}

function paintSubmission(
    id: string, submission: IdeaSubmission,
): void {
    const idea = ideaState?.ideas
        .find(i => i.idForLink() === id);
    if (!listEl || !idea) return;
    const submitter = $(
        `[data-idea-submitter="${id}"]`, listEl,
    );
    if (submitter) {
        setHtml(submitter, buildIdeaSubmitterSlot(submission));
    }
    const readiness = $(
        `[data-idea-readiness="${id}"]`, listEl,
    );
    if (readiness) {
        setHtml(
            readiness,
            buildIdeaReadinessSlot(idea, submission),
        );
    }
}

// The address names the idea to open; with none named, or
// one no longer listed, the first card opens.
function onIdeasLoaded(
    ideas: Idea[],
    teamListEl: HTMLElement,
    panel: HTMLElement,
    params: Record<string, string> | undefined,
): Promise<void> {
    // The button is static markup: the empty render hides it
    // (onEmpty) and a populated one shows it again, so the
    // empty→populated re-init keeps its CTA.
    $('#create-idea-btn', document)
        ?.classList.remove('hidden');
    ideaState = buildInitialIdeaListState(ideas);
    listEl = teamListEl;
    badgesEl = $(
        '#status-badges', document,
    );
    panelEl = panel;
    panel.classList.remove('hidden');
    initIdeaPanel(panel, rereadPanel, signal);
    const cards: CardPicker = new CardPicker({
        list: teamListEl,
        panel,
        cardAttribute: 'data-idea-card',
        openId: openIdeaId,
        holdsInput: ideaIsEditing,
        pick: (id) => {
            cards.pickBeside(
                id, ideaIsEditing,
                (picked) => void openIdea(picked),
            );
        },
    }, signal);
    picker = cards;

    rerenderIdeas();
    fillSubmissions(ideas);
    if (badgesEl) {
        badgesEl.addEventListener(
            'click', onBadgeClick,
            { signal },
        );
    }
    listEl.addEventListener(
        'click', onConvertClick,
        { signal },
    );
    bindListSearch(
        '#idea-search', '#idea-search-icon',
        onSearch, signal,
    );

    subscribeIdeaChanges(() => void refresh());

    const selection = new ListSelection<Idea>({
        list: teamListEl,
        cardAttribute: 'data-idea-card',
        noun: { one: 'idea', many: 'ideas' },
        openId: openIdeaId,
        itemsOf: listedIdeas,
        nameOf: idea => idea.titleText(),
        actions: IDEA_ACTIONS,
        save: saveIdeaPosition,
        reread: () => void refresh(),
    }, signal);
    initDragReorder(
        listEl,
        '[data-idea-card]',
        'data-idea-card',
        (id, newPosition) => void saveIdeaPosition(id, newPosition),
        selection,
    );

    const named = params?.id;
    const id = named !== undefined && isListed(ideas, named)
        ? named
        : cards.firstId();
    if (id === null) return Promise.resolve();
    const opened = openIdea(id);
    cards.markOpen();
    return opened;
}

// What the bar offers a group of ideas: each action the
// panel offers one, under the panel's own rule.
const IDEA_ACTIONS: readonly MassAction<Idea>[] = [
    {
        id: 'submit-review',
        label: 'Submit for review',
        done: 'Submitted',
        can: idea => idea.canBeSubmittedForReview()
            && ideaState?.submissions.get(idea.idForLink())
                ?.kind === 'recorded',
        why: 'not ready, or not active or sent back',
        run: idea => postIdeaStateChange(
            sessionContext(), idea.message, 'in_review',
        ),
        warning: null,
        passOver: null,
        danger: false,
    },
    {
        id: 'approve',
        label: 'Approve',
        done: 'Approved',
        can: idea => idea.isReviewable(),
        why: 'not in review',
        run: idea => postIdeaStateChange(
            sessionContext(), idea.message, 'approved',
        ),
        warning: null,
        passOver: null,
        danger: false,
    },
    {
        id: 'archive',
        label: 'Archive',
        done: 'Archived',
        can: idea => idea.canBeArchived(),
        why: 'in review, or already a project',
        run: idea => postIdeaStateChange(
            sessionContext(), idea.message, 'archived',
        ),
        warning: 'Archived ideas leave the Ideas list. They'
            + ' can\'t be restored from the app.',
        passOver: null,
        danger: true,
    },
];

function listedIdeas(ids: readonly string[]): readonly Idea[] {
    if (!ideaState) return [];
    const ideas = ideaState.ideas;
    return ids.flatMap(id =>
        ideas.filter(idea => idea.idForLink() === id));
}

// One card's new place in the list, from a drag, the
// handle's arrow keys, or the selection bar.
async function saveIdeaPosition(
    id: string, position: number,
): Promise<void> {
    if (!ideaState) return;
    const held = ideaState.ideas
        .find(idea => idea.idForLink() === id);
    if (!held) return;
    const saved = await putIdea(
        sessionContext(), held.message,
        {
            ...documentFieldsOf(held.message),
            position,
        },
    );
    // The next drag of this card latches the head this
    // save made, not the one it replaced.
    if (!ideaState) return;
    ideaState = applyIdeaListUpdate(
        ideaState,
        ideaState.ideas.map(idea =>
            idea.idForLink() === id
                ? ideaOf(saved)
                : idea),
    );
}

function isListed(ideas: readonly Idea[], id: string): boolean {
    return ideas.some(idea => idea.idForLink() === id);
}

// A write here or in another tab: list again, then ring the
// panel, which reads now or when its form closes.
async function refresh(): Promise<void> {
    if (!ideaState || !listEl || !picker) return;
    const updated = await getIdeas(
        sessionContext(),
    );
    ideaState = applyIdeaListUpdate(
        ideaState, updated,
    );
    rerenderIdeas();
    fillSubmissions(updated);
    ringIdeaPanel();
}

// The open idea again. One that has left the list, archived,
// gives way to the first card.
async function rereadPanel(): Promise<void> {
    if (!ideaState) return;
    const open = openIdeaId();
    if (open !== null && isListed(ideaState.ideas, open)) {
        await reloadIdea();
        return;
    }
    leaveIdea(openFirstIdea);
}

function openFirstIdea(): void {
    if (!picker) return;
    const first = picker.firstId();
    if (first === null) {
        const panel = panelEl;
        if (panel) repaintPanel(panel, () => panel.replaceChildren());
        return;
    }
    putAddress(itemAddress(getHref(), first));
    void openIdea(first);
    picker.markOpen();
}

function rerenderIdeas(): void {
    if (!ideaState || !listEl || !picker) return;
    const presenter =
        new IdeaListPresenter(ideaState);
    if (badgesEl) {
        presenter.renderBadges(badgesEl);
    }
    const list = listEl;
    picker.repaintCards(() => presenter.renderList(list));
    picker.markOpen();
}

// A filter narrows the list only: the open idea stays open.
function onBadgeClick(e: MouseEvent): void {
    if (
        !ideaState || !badgesEl || !listEl
    ) return;
    if (
        !(e.target instanceof HTMLElement)
    ) return;
    const badge = e.target.closest<HTMLElement>(
        '[data-state]',
    );
    if (!badge) return;
    const s = getRequiredAttribute(badge, 'data-state');
    if (!isIdeaState(s)) return;
    ideaState = applyIdeaFilterToggle(
        ideaState, s,
    );
    rerenderIdeas();
}

// A search narrows the list only, as a filter does.
function onSearch(text: string): void {
    if (!ideaState) return;
    ideaState = applyIdeaSearch(ideaState, text);
    rerenderIdeas();
}

// The card's Convert button goes to conversion.
function onConvertClick(e: MouseEvent): void {
    if (
        !(e.target instanceof Element)
    ) return;
    const convertBtn = e.target
        .closest<HTMLElement>(
            '[data-idea-convert]',
        );
    if (!convertBtn) return;
    navigateTo('idea-convert', {
        ideaId: getRequiredAttribute(
            convertBtn,
            'data-idea-convert',
        ),
    });
}
