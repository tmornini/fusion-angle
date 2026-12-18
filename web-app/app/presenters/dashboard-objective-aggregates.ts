import { html, type SafeHtml } from '../safe-html.ts';
import type { HttpMessage } from
    '../../../shared/http-message/http-message.ts';
import type {
    ObjectiveEntity,
    ObjectiveId,
} from '../../../shared/types.ts';
import { ICON_SIZE, iconTrendingUp } from '../icons.ts';
import { buildGoalRow } from './gauge.ts';
import type { TrendPoint } from '../scoring-aggregate.ts';
import { buildSparkline } from './sparkline.ts';
import { mutedEmptyNote } from './empty-note.ts';
import { buildPageUrl } from '../navigation.ts';

interface Definition {
    name: string;
    description: string;
}

interface Aggregate {
    objectiveId: ObjectiveId;
    baselineMean: number | undefined;
    latestActualMean: number | undefined;
    projectsBaselineScored: number;
    projectsActualScored: number;
}

export class DashboardObjectiveAggregatesPresenter {
    readonly #activeObjectives: HttpMessage<ObjectiveEntity>[];
    readonly #defs: Map<ObjectiveId, Definition>;
    readonly #aggregates: Aggregate[];
    readonly #trendlines: Map<ObjectiveId, TrendPoint[]>;

    constructor(
        activeObjectives: HttpMessage<ObjectiveEntity>[],
        defs: Map<ObjectiveId, Definition>,
        aggregates: Aggregate[],
        trendlines: Map<ObjectiveId, TrendPoint[]>,
    ) {
        this.#activeObjectives = activeObjectives;
        this.#defs = defs;
        this.#aggregates = aggregates;
        this.#trendlines = trendlines;
    }

    buildCard(): SafeHtml {
        const aggMap = new Map(
            this.#aggregates.map(
                a => [a.objectiveId, a],
            ),
        );
        return html`
            <div class="${
                'card gauge-card'
                + ' objective-aggregates-card'
            }">
                <div class="${
                    'flex items-center gap-3 mb-5'
                }">
                    <div class="icon-box">
                        ${iconTrendingUp(ICON_SIZE.xl, '')}
                    </div>
                    <h3 class="${
                        'text-sm font-semibold'
                    }">Objectives</h3>
                </div>
                ${this.#activeObjectives.length === 0
                    ? this.#noObjectives()
                    : html`<ul class="objective-aggregates-rows">
                    ${this.#activeObjectives
                        .map(m => m.body().toValue())
                        .map(o => this.#row(o, aggMap.get(o.id)))
                    }
                </ul>`}
            </div>
        `;
    }

    #noObjectives(): SafeHtml {
        return mutedEmptyNote(html`No objectives yet.
            <a class="text-primary font-medium"
                href="${buildPageUrl('organization')}"
                >Add one on the Organization page.</a>`);
    }

    #row(
        o: ObjectiveEntity,
        agg: Aggregate | undefined,
    ): SafeHtml {
        const def = this.#defs.get(o.id);
        if (!def) {
            throw new Error(
                `objective definition missing for ${o.id}`,
            );
        }
        const empty = !agg
            || agg.projectsBaselineScored === 0;
        const baseline = agg
            ? agg.baselineMean : undefined;
        const actual = agg
            ? agg.latestActualMean : undefined;
        const goal = buildGoalRow(
            actual, baseline, 'objective-' + o.id,
        );
        const points = this.#trendlines.get(o.id) ?? [];
        return html`
            <li class="score-row"
                data-objective-id="${o.id}"
                data-empty="${empty}"
                tabindex="0">
                <span class="score-row-label">
                    <span class="score-row-link">${
                        def.name
                    }</span>
                </span>
                <span class="score-row-gauge">
                    ${goal.gauge}
                </span>
                <span class="score-row-sparkline">
                    ${buildSparkline(points)}
                </span>
                ${goal.words}
            </li>
        `;
    }
}
