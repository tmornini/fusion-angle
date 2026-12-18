import {
    html,
    SafeHtml,
} from '../safe-html.ts';
import {
    type IconSize,
    ICON_SIZE,
    iconDollarSign,
    iconClock,
    iconZap,
} from '../icons.ts';
import type {
    BipolarArc,
    GaugeBetter,
    GaugeData,
    GaugeIcon,
    GaugeTheme,
} from '../dashboard.ts';
import { formatSigned } from '../scoring-format.ts';

type GaugeTone =
    'primary' | 'success' | 'warning';

const THEME_TONE: Record<
    GaugeTheme,
    GaugeTone
> = {
    blue: 'primary',
    green: 'success',
    amber: 'warning',
};

const ICON_FNS: Record<
    GaugeIcon,
    (
        size: IconSize,
        cssClass: string,
    ) => SafeHtml
> = {
    dollarSign: iconDollarSign,
    clock: iconClock,
    zap: iconZap,
};

const ARC_OUTER_R = 65;
const ARC_INNER_R = 45;
const ARC_OUTER_HALF = Math.PI * ARC_OUTER_R / 2;
const ARC_INNER_HALF = Math.PI * ARC_INNER_R / 2;
const OUTER_PATH_D =
    'M 25 85 A 65 65 0 0 1 155 85';
const INNER_PATH_D =
    'M 45 85 A 45 45 0 0 1 135 85';
const OUTER_HALF_LEFT_D =
    'M 90 20 A 65 65 0 0 0 25 85';
const OUTER_HALF_RIGHT_D =
    'M 90 20 A 65 65 0 0 1 155 85';
const INNER_HALF_LEFT_D =
    'M 90 40 A 45 45 0 0 0 45 85';
const INNER_HALF_RIGHT_D =
    'M 90 40 A 45 45 0 0 1 135 85';
const ARC_APEX_X = 90;
const OUTER_APEX_Y = 20;
const INNER_APEX_Y = 40;
const ZERO_MARK_R = 4;

interface SvgDims {
    readonly width: number;
    readonly height: number;
}

const SVG_DIMS: Record<
    'large' | 'small',
    SvgDims
> = {
    large: { width: 180, height: 95 },
    small: { width: 100, height: 53 },
};

interface BipolarFill {
    readonly half: 'left' | 'right' | 'zero' | 'none';
    readonly offset: number;
}

function bipolarFill(
    value: number | undefined,
    halfArc: number,
): BipolarFill {
    if (value === undefined) {
        return { half: 'none', offset: 0 };
    }
    if (value === 0) {
        return { half: 'zero', offset: 0 };
    }
    const mag = Math.min(
        100, Math.abs(value),
    ) / 100;
    return {
        half: value < 0 ? 'left' : 'right',
        offset: halfArc - mag * halfArc,
    };
}

function buildBipolarGradient(
    id: string,
    side: 'left' | 'right',
): SafeHtml {
    const x1 = side === 'left' ? '100%' : '0%';
    const x2 = side === 'left' ? '0%' : '100%';
    const extreme = side === 'left'
        ? 'hsl(var(--error))'
        : 'hsl(var(--success))';
    return html`
                <linearGradient
                    id="${id}"
                    x1="${x1}" y1="0%"
                    x2="${x2}" y2="0%">
                    <stop offset="0%"
                        stop-color="${
                            'hsl(var(--warning))'
                        }"
                        stop-opacity="0.6"/>
                    <stop offset="100%"
                        stop-color="${extreme}"
                        stop-opacity="1"/>
                </linearGradient>`;
}

function buildBipolarFillPath(
    fill: BipolarFill,
    leftPathD: string,
    rightPathD: string,
    leftGradId: string,
    rightGradId: string,
    halfArc: number,
    apexY: number,
): SafeHtml {
    if (fill.half === 'none') return html``;
    if (fill.half === 'zero') {
        return html`
            <circle class="gauge-arc-zero-mark"
                cx="${ARC_APEX_X}" cy="${apexY}"
                r="${ZERO_MARK_R}"/>`;
    }
    const d = fill.half === 'left'
        ? leftPathD
        : rightPathD;
    const gradId = fill.half === 'left'
        ? leftGradId
        : rightGradId;
    return html`
            <path class="gauge-arc-bipolar-half"
                d="${d}"
                fill="none"
                stroke="${
                    'url(#' + gradId + ')'
                }"
                stroke-linecap="round"
                stroke-dasharray="${halfArc}"
                stroke-dashoffset="${fill.offset}"
                style="${
                    '--dash-full:' + halfArc
                }"/>`;
}

export function buildBipolarGaugeSvg(
    outer: BipolarArc,
    inner: BipolarArc,
    elementId: string,
    size: 'large' | 'small',
): SafeHtml {
    const outerFill = bipolarFill(
        outer.value, ARC_OUTER_HALF,
    );
    const innerFill = bipolarFill(
        inner.value, ARC_INNER_HALF,
    );
    const dims = SVG_DIMS[size];
    const ol = 'outer-left-' + elementId;
    const or = 'outer-right-' + elementId;
    const il = 'inner-left-' + elementId;
    const ir = 'inner-right-' + elementId;
    return html`
        <svg width="${dims.width}"
            height="${dims.height}"
            viewBox="0 0 180 95"
            class="overflow-visible"
            data-size="${size}">
            <defs>
                ${buildBipolarGradient(ol, 'left')}
                ${buildBipolarGradient(or, 'right')}
                ${buildBipolarGradient(il, 'left')}
                ${buildBipolarGradient(ir, 'right')}
            </defs>
            <path class="gauge-arc-track"
                d="${OUTER_PATH_D}"
                fill="none"
                stroke="${
                    'hsl(var(--muted))'
                }"
                stroke-linecap="round"
                opacity="0.3"/>
            ${buildBipolarFillPath(
                outerFill,
                OUTER_HALF_LEFT_D,
                OUTER_HALF_RIGHT_D,
                ol, or, ARC_OUTER_HALF,
                OUTER_APEX_Y,
            )}
            <path class="gauge-arc-track"
                d="${INNER_PATH_D}"
                fill="none"
                stroke="${
                    'hsl(var(--muted))'
                }"
                stroke-linecap="round"
                opacity="0.3"/>
            ${buildBipolarFillPath(
                innerFill,
                INNER_HALF_LEFT_D,
                INNER_HALF_RIGHT_D,
                il, ir, ARC_INNER_HALF,
                INNER_APEX_Y,
            )}
        </svg>`;
}

// The dashboard card: one half circle filled to the
// actual value, a tick at the baseline, and the track
// tinted good, on track and bad on either side of it.
const GOAL_CX = 90;
const GOAL_CY = 80;
const GOAL_R = 60;
const GOAL_ARC_D =
    `M ${GOAL_CX - GOAL_R} ${GOAL_CY}`
    + ` A ${GOAL_R} ${GOAL_R} 0 0 1`
    + ` ${GOAL_CX + GOAL_R} ${GOAL_CY}`;
const GOAL_VIEWBOX = '14 4 152 84';
const GOAL_MARK_INNER_R = 48;
const GOAL_MARK_OUTER_R = 72;
// A value within this share of the baseline is on track.
const ON_TRACK_SHARE = 0.1;
// The scale runs this far past the larger of the two
// values, so neither end of the arc is ever full.
const SCALE_HEADROOM = 1.25;
// The on-track band never draws thinner than this share
// of the arc, so a small baseline still shows it.
const BAND_MIN_SHARE = 0.08;
// Clip wedges fan out from the center well past the arc.
const WEDGE_REACH = 200;
const WEDGE_STEPS = 24;
// Below the baseline, so a wedge at either end also
// takes in that end's round cap.
const WEDGE_CAP_Y = 100;

type GaugeStatus = 'success' | 'warning' | 'error';

interface GoalVerdict {
    readonly status: GaugeStatus;
    readonly words: string;
    // The words up to the baseline: "56% over"; on track,
    // the whole "on baseline".
    readonly lead: string;
}

function goalVerdict(
    actual: number,
    baseline: number,
    better: GaugeBetter,
    baselineWord: string,
): GoalVerdict {
    const gap = actual - baseline;
    const share = baseline === 0
        ? Math.sign(gap)
        : gap / Math.abs(baseline);
    if (Math.abs(share) <= ON_TRACK_SHARE) {
        const words = 'on ' + baselineWord;
        return { status: 'warning', words, lead: words };
    }
    const side = gap < 0 ? 'under' : 'over';
    const pct = baseline === 0
        ? ''
        : Math.round(Math.abs(share) * 100) + '% ';
    const improved = better === 'lower'
        ? gap < 0
        : gap > 0;
    const lead = pct + side;
    return {
        status: improved ? 'success' : 'error',
        words: lead + ' ' + baselineWord,
        lead,
    };
}

function arcPoint(
    share: number,
    r: number,
): readonly [number, number] {
    const a = Math.PI * (1 - share);
    return [
        GOAL_CX + r * Math.cos(a),
        GOAL_CY - r * Math.sin(a),
    ];
}

function wedgeClip(
    id: string,
    from: number,
    to: number,
): SafeHtml {
    const pts: (readonly [number, number])[] = [
        [GOAL_CX, GOAL_CY],
    ];
    for (let k = 0; k <= WEDGE_STEPS; k++) {
        pts.push(arcPoint(
            from + (to - from) * k / WEDGE_STEPS,
            WEDGE_REACH,
        ));
    }
    const left = GOAL_CX - WEDGE_REACH;
    const right = GOAL_CX + WEDGE_REACH;
    if (to >= 1) pts.push([right, WEDGE_CAP_Y]);
    if (from <= 0) pts.push([left, WEDGE_CAP_Y]);
    if (from <= 0 && to >= 1) {
        pts.push([right, WEDGE_CAP_Y]);
    } else if (from <= 0 || to >= 1) {
        pts.push([GOAL_CX, WEDGE_CAP_Y]);
    }
    const points = pts.map(
        p => p.map(n => n.toFixed(1)).join(','),
    ).join(' ');
    return html`<clipPath id="${id}"
                clipPathUnits="userSpaceOnUse"><polygon
                points="${points}"/></clipPath>`;
}

interface GoalScale {
    readonly at: (x: number) => number;
}

function goalScale(
    actual: number,
    baseline: number,
): GoalScale {
    // Zero is always on the arc, with headroom past the
    // farthest value on either side of it.
    const lo = Math.min(0, actual, baseline)
        * SCALE_HEADROOM;
    const hi = Math.max(0, actual, baseline)
        * SCALE_HEADROOM;
    const span = hi - lo;
    return {
        at: x => span > 0
            ? Math.max(0, Math.min(
                1, (x - lo) / span,
            ))
            : 0,
    };
}

function buildGoalZones(
    baseline: number,
    better: GaugeBetter,
    scale: GoalScale,
    elementId: string,
): SafeHtml {
    const mark = scale.at(baseline);
    const band = Math.abs(baseline) * ON_TRACK_SHARE;
    const bandStart = Math.max(0, Math.min(
        scale.at(baseline - band),
        mark - BAND_MIN_SHARE,
    ));
    const badId = 'goal-bad-' + elementId;
    const midId = 'goal-mid-' + elementId;
    const bad = better === 'lower'
        ? wedgeClip(badId, mark, 1)
        : wedgeClip(badId, 0, mark);
    return html`
            <defs>
                ${bad}
                ${wedgeClip(midId, bandStart, mark)}
            </defs>
            <path class="gauge-goal-zone"
                data-zone="good"
                d="${GOAL_ARC_D}"/>
            <path class="gauge-goal-zone"
                data-zone="bad"
                clip-path="${'url(#' + badId + ')'}"
                d="${GOAL_ARC_D}"/>
            <path class="gauge-goal-zone"
                data-zone="mid"
                clip-path="${'url(#' + midId + ')'}"
                d="${GOAL_ARC_D}"/>`;
}

function buildGoalMark(
    baseline: number,
    scale: GoalScale,
): SafeHtml {
    const at = scale.at(baseline);
    const [x1, y1] = arcPoint(at, GOAL_MARK_INNER_R);
    const [x2, y2] = arcPoint(at, GOAL_MARK_OUTER_R);
    return html`
            <line class="gauge-goal-mark"
                x1="${x1.toFixed(1)}"
                y1="${y1.toFixed(1)}"
                x2="${x2.toFixed(1)}"
                y2="${y2.toFixed(1)}"/>`;
}

// The fill path's length is 1, so its dash offset is
// the unfilled share of the arc.
function buildGoalFill(
    actual: number,
    scale: GoalScale,
): SafeHtml {
    const offset = 1 - scale.at(actual);
    return html`
            <path class="gauge-goal-fill"
                d="${GOAL_ARC_D}"
                pathLength="1"
                stroke-dasharray="1 2"
                stroke-dashoffset="${offset.toFixed(4)}"/>`;
}

interface GoalParts {
    readonly status: GaugeStatus | undefined;
    readonly svgBody: SafeHtml;
    readonly words: string;
}

function goalParts(
    data: GaugeData,
    elementId: string,
): GoalParts {
    const actual = data.inner.value;
    const baseline = data.outer.value;
    const baselineWord =
        data.outer.label.toLowerCase();
    const named = data.outer.label + ' '
        + data.outer.display;
    if (actual === undefined
        || baseline === undefined) {
        return {
            status: undefined,
            svgBody: html`
            <path class="gauge-goal-zone"
                d="${GOAL_ARC_D}"/>`,
            words: named,
        };
    }
    const scale = goalScale(actual, baseline);
    const verdict = goalVerdict(
        actual, baseline, data.better, baselineWord,
    );
    const lowerNote = data.better === 'lower'
        ? ' · lower is better'
        : '';
    return {
        status: verdict.status,
        svgBody: html`
            ${buildGoalZones(
                baseline, data.better, scale, elementId,
            )}
            ${buildGoalFill(actual, scale)}
            ${buildGoalMark(baseline, scale)}`,
        words: named + ' · ' + verdict.words
            + lowerNote,
    };
}

// A score row's gauge and its verdict: the card's half
// circle at row size, filled to the latest actual score and
// ticked at the baseline, and the same facts in words, with
// an arrow, so the state never rests on color alone.
export interface GoalRow {
    readonly gauge: SafeHtml;
    readonly words: SafeHtml;
}

const VERDICT_ARROW: Record<GaugeStatus, Record<'up' | 'down', string>> = {
    success: { up: '↑', down: '↓' },
    warning: { up: '→', down: '→' },
    error: { up: '↑', down: '↓' },
};

// A baseline with nothing measured against it yet: its
// tick on an unfilled gauge.
function unmeasuredGoalRow(
    baseline: number,
    elementId: string,
): GoalRow {
    const base = formatSigned(Math.round(baseline));
    const scale = goalScale(baseline, baseline);
    return {
        gauge: html`
            <svg class="gauge-goal gauge-goal-row"
                viewBox="${GOAL_VIEWBOX}"
                role="img"
                aria-label="${'Not scored yet, baseline ' + base}">
            ${buildGoalZones(
                baseline, 'higher', scale, elementId,
            )}
            ${buildGoalMark(baseline, scale)}
            </svg>`,
        words: html`
            <span class="score-row-words">
                <span class="text-muted">Not scored yet</span>
                <span class="text-muted">${
                    'baseline score ' + base
                }</span>
            </span>`,
    };
}

export function buildGoalRow(
    actual: number | undefined,
    baseline: number | undefined,
    elementId: string,
): GoalRow {
    if (actual === undefined && baseline !== undefined) {
        return unmeasuredGoalRow(baseline, elementId);
    }
    if (actual === undefined || baseline === undefined) {
        return {
            gauge: html`
            <svg class="gauge-goal gauge-goal-row"
                viewBox="${GOAL_VIEWBOX}"
                aria-hidden="true">
            <path class="gauge-goal-zone"
                d="${GOAL_ARC_D}"/>
            </svg>`,
            words: html`
            <span class="score-row-words">
                <span class="text-muted">Not scored yet</span>
            </span>`,
        };
    }
    const scale = goalScale(actual, baseline);
    const verdict = goalVerdict(
        actual, baseline, 'higher', 'baseline',
    );
    // A row names the score it weighs, so its verdict never
    // reads as the Impact card's. The verdict shown stops at
    // its side, "score 56% over", to fit its column; the
    // muted line under it, "baseline score +50", ends the
    // sentence. The label says it whole.
    const shown = formatSigned(Math.round(actual));
    const base = formatSigned(Math.round(baseline));
    const arrow = VERDICT_ARROW[verdict.status][
        actual < baseline ? 'down' : 'up'
    ];
    return {
        gauge: html`
            <svg class="gauge-goal gauge-goal-row"
                data-status="${verdict.status}"
                viewBox="${GOAL_VIEWBOX}"
                role="img"
                aria-label="${
                    shown + ', baseline ' + base
                    + ' · score ' + verdict.words
                }">
            ${buildGoalZones(
                baseline, 'higher', scale, elementId,
            )}
            ${buildGoalFill(actual, scale)}
            ${buildGoalMark(baseline, scale)}
            <text class="gauge-goal-value"
                x="${GOAL_CX}" y="74"
                text-anchor="middle">${shown}</text>
            </svg>`,
        words: html`
            <span class="score-row-words">
                <span class="score-row-verdict"
                    data-status="${verdict.status}">${
                    arrow + ' score ' + verdict.lead
                }</span>
                <span class="text-muted">${
                    'baseline score ' + base
                }</span>
            </span>`,
    };
}

export class GaugePresenter {
    readonly #data: GaugeData;

    constructor(data: GaugeData) {
        this.#data = data;
    }

    render(): SafeHtml {
        const data = this.#data;
        const elementId = data.title
            .replace(/\s+/g, '-')
            .toLowerCase();
        const tone = THEME_TONE[data.theme];
        const iconFn = ICON_FNS[data.icon];
        const parts = goalParts(data, elementId);
        const label = data.title + ': '
            + data.inner.display + ', '
            + parts.words;
        return html`
    <div class="card gauge-card gauge-goal-card"
        data-status="${parts.status ?? 'none'}">
        <div class="gauge-goal-head">
            <div class="icon-box"
                data-tone="${tone}">
                ${iconFn(
                    ICON_SIZE.xl,
                    data.iconCssClass,
                )}
            </div>
            <h3 class="${
                'text-sm font-semibold'
            }">${data.title}</h3>
        </div>
        <div class="gauge-arc-container">
            <svg class="gauge-goal"
                viewBox="${GOAL_VIEWBOX}"
                role="img"
                aria-label="${label}">
            ${parts.svgBody}
            <text class="gauge-goal-value"
                x="${GOAL_CX}" y="74"
                text-anchor="middle">${
                    data.inner.display
                }</text>
            </svg>
        </div>
        <p class="gauge-goal-words">${parts.words}</p>
    </div>`;
    }
}
