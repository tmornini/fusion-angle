import {
    html,
    SafeHtml,
} from '../safe-html.ts';
import {
    ICON_SIZE,
    iconBarChart,
} from '../icons.ts';
import type {
    FlowSummary,
} from '../../../client/flows.ts';
import { buildPageUrl } from '../navigation.ts';

export class FlowPresenter {
    readonly #flow: FlowSummary;
    readonly #projectName: string | undefined;

    constructor(
        flow: FlowSummary,
        projectName: string | undefined,
    ) {
        this.#flow = flow;
        this.#projectName = projectName;
    }

    render(): SafeHtml {
        const f = this.#flow;
        const projectName = this.#projectName;
        return html`
    <div class="${
        'list-detail-row cursor-pointer'
    }"
        data-flow-card="${f.id}">
        <div class="${
            'flex items-start '
            + 'justify-between gap-3'
        }">
            <div class="flex-fill min-w-0">
                <h3 class="list-detail-row-title"><a href="${
                    buildPageUrl(
                        'flows',
                        { id: f.id },
                    )
                }">${f.name}</a></h3>
                <p class="list-detail-row-meta">${
                    projectName
                        ? html`${projectName} · `
                        : html``
                }${f.nodeCount} ${
                    f.nodeCount === 1
                        ? 'state'
                        : 'states'
                } · ${f.edgeCount} ${
                    f.edgeCount === 1
                        ? 'transition'
                        : 'transitions'
                }</p>
            </div>
            <div class="${
                'list-detail-row-aside flex items-center gap-1'
            }"><button
                class="${
                    'btn btn-ghost'
                    + ' btn-icon'
                    + ' flow-card-stats-btn'
                }"
                data-flow-stats="${f.id}"
                title="Stats"
                aria-label="Flow statistics"
                >${
                iconBarChart(ICON_SIZE.base, '')
            }</button></div>
        </div>
    </div>`;
    }
}
