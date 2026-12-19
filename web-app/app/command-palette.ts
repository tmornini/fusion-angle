import {
    $, $$, $input, $required,
} from './dom.ts';
import {
    html,
    setHtml,
    SafeHtml,
    trusted,
    escapeForHtml,
} from './safe-html.ts';
import {
    ICON_SIZE,
    iconSearch,
    iconLightbulb,
    iconFolderKanban,
    iconPerson,
    iconX,
} from './icons.ts';
import {
    putLocation,
} from './adapters/index.ts';
import {
    getIdeas,
    getProjects,
    getHumanMembers,
    featuredHumanMembers,
    ideaOf,
    projectOf,
    queryOrganization,
    subscribeIdeaChanges,
    subscribeProjectChanges,
    subscribeHumanMemberChanges,
    humanMemberName,
    membershipReadName,
    type OrganizationMatches,
} from '../../client/index.ts';
import { subscribeToAny } from '../../client/channels.ts';
import { getClient, sessionContext } from './client.ts';
import {
    Idea,
    Project,
    HumanMember,
    ideaIsVisible,
    type MembershipProfile,
    type MembershipReadEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    QUERY_TEXT_MAX_LENGTH,
    rankedBySearch,
} from '../../shared/search-match.ts';
import {
    PAGE_REGISTRY,
} from './page-registry.ts';
import { buildPageUrl } from './navigation.ts';
import { pluralize } from './format.ts';
import { log } from './logger.ts';

export interface SearchItem {
    id: string;
    title: string;
    meta: string;
    category:
        | 'ideas'
        | 'projects'
        | 'members'
        | 'pages';
    icon: SafeHtml;
    href: string;
}

// A page matches on its keywords as well as its title, in
// the browser; nothing else the palette lists matches here.
export interface PageSearchEntry {
    readonly item: SearchItem;
    readonly keywords: string;
}

const DEBOUNCE_MS = 100;
const PALETTE_DEFAULT_RESULT_COUNT = 12;

function buildPageList(
): PageSearchEntry[] {
    const result: PageSearchEntry[] = [];
    for (
        const [name, entry]
        of Object.entries(PAGE_REGISTRY)
    ) {
        if (entry.searchable === false)
            continue;
        if (!entry.keywords) continue;
        const iconFn = entry.icon;
        result.push({
            item: {
                id: 'page-' + result.length,
                title: entry.title,
                meta: 'Page',
                category: 'pages',
                icon: iconFn
                    ? iconFn(
                        ICON_SIZE.base, '',
                    )
                    : iconSearch(
                        ICON_SIZE.base, '',
                    ),
                href: buildPageUrl(name),
            },
            keywords: entry.keywords,
        });
    }
    return result;
}

const pages: PageSearchEntry[] =
    buildPageList();

interface CommandPaletteState {
    isOpen: boolean;
    activeIndex: number;
    allItems: SearchItem[];
    filteredItems: SearchItem[];
    isDataLoaded: boolean;
    searchSequence: number;
    debounceTimeoutId:
        ReturnType<typeof setTimeout>
        | null;
    backdrop: HTMLElement | null;
    dialog: HTMLElement | null;
    input: HTMLInputElement | null;
    list: HTMLElement | null;
    liveRegion: HTMLElement | null;
    previousFocusElement:
        HTMLElement | null;
}

function buildHighlightedMatch(
    text: string,
    query: string,
): SafeHtml {
    if (!query.trim())
        return trusted(escapeForHtml(text));
    const escaped = escapeForHtml(text);
    const escapedQuery =
        escapeForHtml(query);
    const safePattern = escapeRegexMetachars(
        escapedQuery,
    );
    const highlightPattern = new RegExp(
        '(' + safePattern + ')',
        'gi',
    );
    return trusted(
        escaped.replace(
            highlightPattern,
            '<mark>$1</mark>',
        ),
    );
}

// Escape regex metacharacters so the
// user's literal query becomes a regex
// that matches itself, not a regex
// that interprets the query.
function escapeRegexMetachars(
    s: string,
): string {
    return s.replace(
        /[.*+?^${}()|[\]\\]/g, '\\$&',
    );
}

const categoryOrder:
    SearchItem['category'][] = [
        'ideas',
        'projects',
        'members',
        'pages',
    ];
const categoryLabels:
    Record<string, string> = {
        ideas: 'Ideas',
        projects: 'Projects',
        members: 'Members',
        pages: 'Pages',
    };

function isCommandPaletteHotkey(
    e: KeyboardEvent,
): boolean {
    return (e.metaKey || e.ctrlKey)
        && e.key === 'k';
}

export function ideaToSearchItem(
    idea: Idea,
): SearchItem {
    return {
        id: 'idea-' + idea.idForLink(),
        title: idea.titleText(),
        meta: idea.stateValue()
            .replace(/-/g, ' '),
        category: 'ideas',
        icon: iconLightbulb(
            ICON_SIZE.base, '',
        ),
        href: buildPageUrl('idea-convert', {
            ideaId: idea.idForLink(),
        }),
    };
}

export function projectToSearchItem(
    project: Project,
): SearchItem {
    return {
        id: 'project-' + project.idForLink(),
        title: project.titleText(),
        meta: 'Progress: '
            + project.progressPercent()
            + '% · '
            + project.stateValue()
                .replace(/-/g, ' '),
        category: 'projects',
        icon: iconFolderKanban(
            ICON_SIZE.base, '',
        ),
        href: buildPageUrl('projects', {
            id: project.idForLink(),
        }),
    };
}

function profileMetaOf(profile: MembershipProfile): string {
    return profile.present
        ? [profile.title, profile.department]
            .filter((part) => part !== '')
            .join(' · ')
        : '';
}

export function humanMemberToSearchItem(
    member: HumanMember,
): SearchItem {
    const title = humanMemberName(member);
    return {
        id: 'member-' + member.idForLink(),
        title,
        meta: profileMetaOf(member.profile()),
        category: 'members',
        icon: iconPerson(
            ICON_SIZE.base, '',
        ),
        href: buildPageUrl('members'),
    };
}

// A matched member shows the title and department its
// joined profile holds, as a featured one does.
export function membershipToSearchItem(
    message: HttpMessage<MembershipReadEntity>,
): SearchItem {
    const membership = message.body().toValue();
    const { profile } = membership;
    return {
        id: 'member-' + membership.identity_id,
        title: membershipReadName(membership),
        meta: profileMetaOf(
            profile === undefined
                ? { present: false }
                : { present: true, ...profile },
        ),
        category: 'members',
        icon: iconPerson(
            ICON_SIZE.base, '',
        ),
        href: buildPageUrl('members'),
    };
}

// An empty query searches nothing: the panel shows the
// head of the index so it always shows something.
export function defaultSearchItems(
    index: readonly SearchItem[],
): SearchItem[] {
    return index.slice(0, PALETTE_DEFAULT_RESULT_COUNT);
}

// The server ranked each family; the pages rank here. The
// answer serves archived ideas, which the index's getIdeas
// hides, so ideaIsVisible hides them here too.
export function matchedSearchItems(
    matches: OrganizationMatches,
    pages: readonly PageSearchEntry[],
    query: string,
): SearchItem[] {
    return [
        ...matches.ideas
            .map(ideaOf)
            .filter(idea => ideaIsVisible(idea.stateValue()))
            .map(ideaToSearchItem),
        ...matches.projects
            .map(projectOf)
            .map(projectToSearchItem),
        ...matches.members.map(membershipToSearchItem),
        ...rankedBySearch(pages, query, page =>
            [page.item.title, page.keywords])
            .map(page => page.item),
    ];
}

export function initCommandPalette(
): void {
    const state: CommandPaletteState = {
        isOpen: false,
        activeIndex: 0,
        allItems: [],
        filteredItems: [],
        isDataLoaded: false,
        searchSequence: 0,
        debounceTimeoutId: null,
        backdrop: null,
        dialog: null,
        input: null,
        list: null,
        liveRegion: null,
        previousFocusElement: null,
    };

    async function getSearchIndex(
    ): Promise<void> {
        if (state.isDataLoaded) return;
        // The index reads ideas, projects, and members — org-bound.
        // On an unscoped session (the anonymous seed on an auth-exempt
        // sidebar page) skip the build rather than 401; a later scoped
        // load reseeds it.
        if (!getClient().sessionIsOrganizationScoped()) return;

        const ctx = sessionContext();
        const [ideas, projects, humans] =
            await Promise.all([
                getIdeas(ctx),
                getProjects(ctx),
                getHumanMembers(ctx),
            ]);
        const featured =
            featuredHumanMembers(humans);

        state.allItems = [
            ...ideas.map(ideaToSearchItem),
            ...projects.map(
                projectToSearchItem,
            ),
            ...featured.map(
                humanMemberToSearchItem,
            ),
            ...pages.map(page => page.item),
        ];
        state.isDataLoaded = true;
    }

    function mutateLoadError(): void {
        if (!state.list) return;
        setHtml(
            state.list,
            html`<div
class="command-palette-empty"
>Search index failed to load. Close and reopen to retry.</div>`,
        );
        if (state.liveRegion) {
            state.liveRegion.textContent =
                'Search index failed to load';
        }
    }

    function mutateResults(
        query: string,
        items: SearchItem[],
    ): void {
        if (!state.list) return;

        state.filteredItems = items;
        state.activeIndex = 0;

        if (
            state.filteredItems.length
            === 0
        ) {
            setHtml(
                state.list,
                html`<div
class="command-palette-empty"
>No results found for "${query}"</div>`,
            );
            if (state.liveRegion)
                state.liveRegion
                    .textContent =
                    'No results found';
            return;
        }

        const grouped: Partial<
            Record<
                SearchItem['category'],
                SearchItem[]
            >
        > = {};
        state.filteredItems.forEach(
            item => {
                if (!grouped[item.category]) {
                    grouped[item.category] = [];
                }
                grouped[item.category]!
                    .push(item);
            },
        );

        const markup: SafeHtml[] = [];
        let posIndex = 0;
        for (
            const category
            of categoryOrder
        ) {
            const items =
                grouped[category];
            if (!items?.length) continue;

            markup.push(
                html`<div
class="command-palette-group-label">${
categoryLabels[category]}</div>`,
            );
            for (
                const item of items
            ) {
                markup.push(
                    html`<div
class="command-palette-item"
role="option"
id="command-palette-item-${item.id}"
data-item-id="${item.id}"
data-href="${item.href}"
aria-posinset="${posIndex + 1}"
aria-setsize="${
state.filteredItems.length}"
aria-selected="${
posIndex === state.activeIndex
    ? 'true'
    : 'false'}">
    <div class="${
        'command-palette-item-icon'
    }">${item.icon}</div>
    <div class="${
        'command-palette-item-content'
    }">
        <div
            class="${
                'command-palette'
                + '-item-title'
            }">${
            buildHighlightedMatch(
                item.title,
                query,
            )}</div>
        <div
            class="${
                'command-palette'
                + '-item-meta'
            }">${item.meta}</div>
    </div>
</div>`,
                );
                posIndex++;
            }
        }

        setHtml(
            state.list,
            html`${markup}`,
        );
        if (state.liveRegion) {
            const count =
                state.filteredItems.length;
            state.liveRegion
                .textContent =
                `${count} `
                + `${pluralize(count, 'result')}`
                + ` found`;
        }
    }

    function mutateActiveItem(): void {
        if (!state.list) return;
        $$(
            '.command-palette-item',
            state.list,
        )
            .forEach((el, i) => {
                el.setAttribute(
                    'aria-selected',
                    i === state.activeIndex
                        ? 'true'
                        : 'false',
                );
            });
        const activeItem =
            state.filteredItems[
                state.activeIndex
            ];
        if (activeItem) {
            const activeEl = $(
                `[data-item-id=`
                + `"${activeItem.id}"]`,
                state.list,
            );
            if (activeEl)
                activeEl.scrollIntoView(
                    { block: 'nearest' },
                );
            if (state.input)
                state.input.setAttribute(
                    'aria-activedescendant',
                    'command-palette-item-'
                        + activeItem.id,
                );
        }
    }

    function moveActiveIndex(
        delta: number,
    ): void {
        const len =
            state.filteredItems.length;
        if (len === 0) return;
        let next = state.activeIndex + delta;
        if (next < 0) next += len;
        if (next >= len) next -= len;
        state.activeIndex = next;
        mutateActiveItem();
    }

    function navigateToItem(
        index: number,
    ): void {
        const item =
            state.filteredItems[index];
        if (!item) return;
        close();
        putLocation(item.href);
    }

    // Every render reads the input's text as it is now and
    // takes a new sequence number; an answer for any other
    // number is for text since replaced, and drops.
    function searchAndRender(): void {
        if (!state.input) return;
        state.searchSequence += 1;
        const sequence = state.searchSequence;
        const query = state.input.value.trim();
        const answer: Promise<SearchItem[]> = query === ''
            ? getSearchIndex().then(() =>
                defaultSearchItems(state.allItems))
            : searchOrganization(query);
        answer.then(
            items => {
                if (sequence !== state.searchSequence) return;
                mutateResults(query, items);
            },
            err => {
                if (sequence !== state.searchSequence) return;
                log.warn(
                    'search load failed',
                    'palette',
                    err,
                );
                mutateLoadError();
            },
        );
    }

    // An unscoped session has no organization to search and
    // builds no index, so it lists nothing, as the empty
    // query's index does.
    async function searchOrganization(
        query: string,
    ): Promise<SearchItem[]> {
        if (!getClient().sessionIsOrganizationScoped()) return [];
        const matches = await queryOrganization(
            sessionContext(), query,
        );
        return matchedSearchItems(matches, pages, query);
    }

    function open(): void {
        if (state.isOpen) return;
        state.isOpen = true;
        state.previousFocusElement =
            document.activeElement
                instanceof HTMLElement
                ? document.activeElement
                : null;

        if (!state.backdrop)
            initCommandPaletteDOM();
        state.backdrop
            ?.classList.remove('hidden');
        state.dialog
            ?.classList.remove('hidden');
        if (state.input) {
            state.input.value = '';
            state.input.focus();
        }

        searchAndRender();
    }

    function close(): void {
        if (!state.isOpen) return;
        state.isOpen = false;
        // A closed palette searches nothing: no pending
        // pause fires, and no answer in flight paints.
        if (state.debounceTimeoutId) {
            clearTimeout(state.debounceTimeoutId);
            state.debounceTimeoutId = null;
        }
        state.searchSequence += 1;
        state.backdrop
            ?.classList.add('hidden');
        state.dialog
            ?.classList.add('hidden');
        if (state.previousFocusElement)
            state
                .previousFocusElement
                .focus();
    }

    function initCommandPaletteDOM(
    ): void {
        state.backdrop =
            document.createElement(
                'div',
            );
        state.backdrop.className =
            'command-palette-backdrop'
            + ' hidden';
        state.backdrop.addEventListener(
            'click',
            close,
        );

        state.dialog =
            document.createElement(
                'div',
            );
        state.dialog.className =
            'command-palette-dialog'
            + ' hidden';
        state.dialog.setAttribute(
            'role',
            'dialog',
        );
        state.dialog.setAttribute(
            'aria-modal',
            'true',
        );
        state.dialog.setAttribute(
            'aria-label',
            'Search',
        );

        setHtml(state.dialog, html`
    <div class="${
        'command-palette-input-wrapper'
    }">
        ${iconSearch(
            ICON_SIZE.xl, '',
        )}
        <input
            class="command-palette-input"
            placeholder="${
                'Search ideas, projects,'
                + ' members, pages…'
            }"
            type="text"
            maxlength="${QUERY_TEXT_MAX_LENGTH}"
            role="combobox"
            aria-expanded="true"
            aria-controls="${
                'command-palette-listbox'
            }"
            aria-autocomplete="list" />
        <button
            class="${
                'btn btn-ghost'
                + ' btn-icon btn-xs'
            }"
            aria-label="Close"
            id="command-palette-close">${
            iconX(ICON_SIZE.base, '')}</button>
    </div>
    <div class="command-palette-list"
        id="command-palette-listbox"
        role="listbox"
        aria-label="${
            'Search results'
        }"></div>
    <div class="${
        'command-palette-footer'
    }">
        <div class="${
            'flex items-center gap-3'
        }">
            ${trusted(
                '<span'
                + ' class="flex'
                + ' items-center'
                + ' gap-1">'
                + '<kbd>↑</kbd>'
                + '<kbd>↓</kbd>'
                + ' Navigate</span>',
            )}
            ${trusted(
                '<span'
                + ' class="flex'
                + ' items-center'
                + ' gap-1">'
                + '<kbd>↵</kbd>'
                + ' Open</span>',
            )}
            ${trusted(
                '<span'
                + ' class="flex'
                + ' items-center'
                + ' gap-1">'
                + '<kbd>Esc</kbd>'
                + ' Close</span>',
            )}
        </div>
    </div>
    <div class="${
        'command-palette-live'
    }"
        role="status"
        aria-live="polite"
        aria-atomic="true"></div>`);

        state.input = $input(
            '.command-palette-input',
            state.dialog,
        );
        state.list = $(
            '#command-palette-listbox',
            state.dialog,
        );
        state.liveRegion = $(
            '.command-palette-live',
            state.dialog,
        );

        let scheduleCount = 0;
        let burstStart = 0;
        state.input?.addEventListener('input', () => {
            // The text changed, so no answer in flight is
            // for it.
            state.searchSequence += 1;
            if (state.debounceTimeoutId) {
                clearTimeout(
                    state.debounceTimeoutId,
                );
            } else {
                scheduleCount = 0;
                burstStart = performance.now();
            }
            scheduleCount += 1;
            const startedAt = burstStart;
            const count = scheduleCount;
            state.debounceTimeoutId = setTimeout(
                () => {
                    const burstDurMs =
                        performance.now() - startedAt;
                    const ratePerSec =
                        burstDurMs > 0
                            ? count / (burstDurMs / 1000)
                            : 0;
                    const callStart =
                        performance.now();
                    searchAndRender();
                    const callDurMs =
                        performance.now() - callStart;
                    log.info(
                        'palette debouncer fire',
                        'debouncer',
                        {
                            delayMs: DEBOUNCE_MS,
                            burstSchedules: count,
                            burstDurMs:
                                Math.round(burstDurMs),
                            keystrokesPerSec:
                                Math.round(
                                    ratePerSec * 10,
                                ) / 10,
                            callDurMs:
                                Math.round(
                                    callDurMs * 100,
                                ) / 100,
                        },
                    );
                },
                DEBOUNCE_MS,
            );
        });

        $required(
            '#command-palette-close',
            state.dialog,
        ).addEventListener(
            'click',
            close,
        );

        state.dialog.addEventListener(
            'keydown',
            (e: KeyboardEvent) => {
                if (
                    e.key === 'Escape'
                ) {
                    e.preventDefault();
                    close();
                    return;
                }
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    moveActiveIndex(1);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    moveActiveIndex(-1);
                    return;
                }
                if (
                    e.key === 'Enter'
                ) {
                    e.preventDefault();
                    navigateToItem(
                        state
                            .activeIndex,
                    );
                    return;
                }
            },
        );

        state.list?.addEventListener(
            'mousemove',
            (e: Event) => {
                if (
                    !(e.target
                        instanceof
                        Element)
                ) return;
                const target =
                    e.target
                        .closest<
                            HTMLElement
                        >(
                            '.command-palette-item',
                        );
                if (target) {
                    const hoveredId =
                        target
                            .getAttribute(
                                'data-item-id',
                            );
                    const hoveredIndex =
                        state
                            .filteredItems
                            .findIndex(
                                item =>
                                    item.id
                                    === hoveredId,
                            );
                    if (
                        hoveredIndex >= 0
                        && hoveredIndex
                            !== state
                                .activeIndex
                    ) {
                        state
                            .activeIndex =
                            hoveredIndex;
                        mutateActiveItem();
                    }
                }
            },
        );

        state.list?.addEventListener(
            'click',
            (e: Event) => {
                if (
                    !(e.target
                        instanceof
                        Element)
                ) return;
                const target =
                    e.target
                        .closest<
                            HTMLElement
                        >(
                            '.command-palette-item',
                        );
                if (target) {
                    const clickedId =
                        target
                            .getAttribute(
                                'data-item-id',
                            );
                    const clickedIndex =
                        state
                            .filteredItems
                            .findIndex(
                                item =>
                                    item.id
                                    === clickedId,
                            );
                    if (
                        clickedIndex >= 0
                    )
                        navigateToItem(
                            clickedIndex,
                        );
                }
            },
        );

        document.body.appendChild(
            state.backdrop,
        );
        document.body.appendChild(
            state.dialog,
        );
    }

    document.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
            if (isCommandPaletteHotkey(e)) {
                e.preventDefault();
                if (state.isOpen)
                    close();
                else open();
            }
        },
    );

    const searchInput = $(
        '#search-input', document,
    );
    searchInput?.addEventListener(
        'focus',
        (e) => {
            e.preventDefault();
            searchInput.blur();
            open();
        },
    );

    const mobileSearchToggle = $(
        '#mobile-search-toggle', document,
    );
    if (mobileSearchToggle) {
        mobileSearchToggle.addEventListener(
            'click',
            (e) => {
                e.preventDefault();
                e.stopPropagation();
                open();
            },
        );
    }

    // The index is a derived snapshot of ideas, projects,
    // and members — it builds lazily on first open and
    // re-derives when any source table rings its change
    // channel, the same freshness covenant the data pages
    // honor. No reads happen until the palette is opened.
    function invalidateSearchIndex(): void {
        state.isDataLoaded = false;
        state.allItems = [];
        if (state.isOpen) searchAndRender();
    }
    subscribeToAny([
        subscribeIdeaChanges,
        subscribeProjectChanges,
        subscribeHumanMemberChanges,
    ], invalidateSearchIndex);
}
