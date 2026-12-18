import {
    assert,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import { buildPageUrl } from
    '../web-app/app/navigation.ts';
import {
    DashboardObjectiveProjectsPresenter,
} from '../web-app/app/presenters/dashboard-objective-projects.ts';
import type { ProjectObjectiveRow } from
    '../web-app/app/scoring-aggregate.ts';

function row(
    projectId: string,
    title: string,
    baseline: number | undefined,
    latestActual: number | undefined,
    values: readonly number[],
): ProjectObjectiveRow {
    return {
        projectId,
        title,
        baseline,
        latestActual,
        points: values.map((value, index) => ({
            at: '2026-05-1'
                + index
                + 'T00:00:00.000000Z',
            value,
        })),
    };
}

function card(
    name: string,
    rows: readonly ProjectObjectiveRow[],
): string {
    return new DashboardObjectiveProjectsPresenter(
        name,
        rows,
    ).buildCard().toString();
}

function sliceRow(html: string, projectId: string): string {
    const start = html.indexOf(
        'data-project-id="' + projectId + '"',
    );
    assert(start >= 0, projectId);
    const slice = html.slice(start);
    return slice.slice(0, slice.indexOf('</li>'));
}

Deno.test(
    'the drilled header is the back button and the name',
    () => {
        const html = card('Raise income', []);
        assert(
            html.includes('objective-aggregates-card'),
        );
        assert(html.includes('objective-drill'));
        assert(html.includes('type="button"'));
        assert(html.includes('data-drill-back'));
        assert(html.includes('⊗'));
        assert(html.includes(
            'aria-label="Back to objectives"',
        ));
        assert(html.includes('justify-between'));
        assertStrictEquals(
            html.includes('← Objectives'),
            false,
        );
        assertMatch(
            html,
            /<h3[^>]*>\s*Raise income\s*<\/h3>/,
        );
        const heading = html.match(
            /<h3[^>]*>[\s\S]*?<\/h3>/,
        );
        assert(heading);
        assertStrictEquals(
            heading[0].includes('<a'),
            false,
        );
        assertStrictEquals(
            html.includes('icon-box'),
            false,
        );
        assertStrictEquals(
            html.includes('score-row'),
            false,
        );
        assertStrictEquals(
            html.includes('data-project-id'),
            false,
        );
    },
);

Deno.test(
    'a drilled row links the name and paints the gauge',
    () => {
        const html = card('Raise income', [
            row('p-b', 'Beta', 32, 25, [20, 40, 25]),
            row('p-a', 'Alpha', undefined, 25, []),
        ]);
        assert(
            html.indexOf('Beta') < html.indexOf('Alpha'),
        );
        const beta = sliceRow(html, 'p-b');
        const href = buildPageUrl('projects', { id: 'p-b' });
        assert(beta.includes('href="' + href + '"'));
        assertMatch(
            beta,
            /<a class="score-row-link" href="/,
        );
        assertMatch(
            beta,
            /class="gauge-goal gauge-goal-row"\s+data-status="error"/,
        );
        assert(beta.includes('id="goal-bad-drill-p-b"'));
        assert(beta.includes('↓ score 22% under</span>'));
        assert(beta.includes('data-direction="up"'));
        assert(beta.includes('data-direction="down"'));
        assert(beta.includes('data-empty="false"'));
        const alpha = sliceRow(html, 'p-a');
        assert(alpha.includes('data-empty="true"'));
        assertStrictEquals(
            alpha.includes('data-status='),
            false,
        );
        assert(alpha.includes('Not scored yet'));
    },
);

Deno.test(
    'score-row names size the first column',
    () => {
        const metrics = Deno.readTextFileSync(
            'web-app/app/styles/components-metrics.css',
        );
        const aggregate = metrics.indexOf(
            '.objective-aggregates-card .score-row {\n'
            + '    grid-template-columns:'
            + ' 12rem 110px minmax(0, 1fr) 9.5rem;\n'
            + '}',
        );
        assert(aggregate >= 0);
        const media = metrics.indexOf(
            '@media (min-width: 768px) {',
        );
        const drilled = metrics.indexOf(
            '.objective-aggregates-card'
            + '.objective-drill .score-row',
        );
        const columns = metrics.indexOf(
            'grid-template-columns:'
            + ' 16.5rem 110px minmax(0, 1fr) 9.5rem;',
        );
        assert(media > aggregate);
        assert(drilled > media);
        assert(columns > drilled);
        const responsive = Deno.readTextFileSync(
            'web-app/app/styles/responsive.css',
        );
        assert(responsive.includes(
            '.objective-aggregates-card .score-row {\n'
            + '        grid-template-columns:'
            + ' minmax(0, 1fr) 110px;\n'
            + '    }',
        ));
    },
);

Deno.test(
    'score-row names share the link affordance',
    () => {
        const metrics = Deno.readTextFileSync(
            'web-app/app/styles/components-metrics.css',
        );
        assert(metrics.includes(
            '.score-row-link {\n'
            + '    cursor: pointer;\n'
            + '    text-decoration: underline;\n'
            + '    text-underline-offset: 0.12em;\n'
            + '}',
        ));
    },
);

Deno.test(
    'the card keeps extra space after the graphs',
    () => {
        const metrics = Deno.readTextFileSync(
            'web-app/app/styles/components-metrics.css',
        );
        assert(metrics.includes(
            'padding-right: calc(var(--space-6) * 1.5);',
        ));
    },
);

Deno.test(
    'the drill close sits equally from the corner',
    () => {
        const metrics = Deno.readTextFileSync(
            'web-app/app/styles/components-metrics.css',
        );
        assert(metrics.includes(
            '.objective-aggregates-card'
            + '.objective-drill {\n'
            + '    position: relative;\n'
            + '}',
        ));
        assert(metrics.includes(
            '.objective-aggregates-card'
            + '.objective-drill [data-drill-back] {\n'
            + '    position: absolute;\n'
            + '    top: var(--space-4);\n'
            + '    right: var(--space-4);\n'
            + '}',
        ));
    },
);

Deno.test(
    'a baseline with no actual keeps its tick and its score',
    () => {
        const html = card('Raise income', [
            row('p-c', 'Gamma', 25, undefined, []),
        ]);
        assert(html.includes('gauge-goal-mark'));
        assert(html.includes('Not scored yet'));
        assert(html.includes('baseline score +25'));
    },
);
