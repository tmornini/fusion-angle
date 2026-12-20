import { assertMatch, assertNotMatch } from '@std/assert';
import type { IdentityRosterRow } from '../client/index.ts';
import { DISPLAY_ABSENT } from '../web-app/app/format.ts';
import {
    IdentityRosterPresenter,
} from '../web-app/app/presenters/identity-list.ts';

// identity-list.ts never reads localStorage (checked
// against the full product tree); window/document are
// stubbed because IdentityRosterPresenter.render walks a
// real DOM element.
globalThis.window = {
    addEventListener: () => {},
} as unknown as Window & typeof globalThis;
// @ts-expect-error — Node global stub
globalThis.document = { addEventListener: () => {} };

function record(): {
    container: HTMLElement;
    html: () => string;
} {
    let value = '';
    const el = {
        set innerHTML(v: string) {
            value = v;
        },
        get innerHTML(): string {
            return value;
        },
    };
    return {
        container: el as unknown as HTMLElement,
        html: () => value,
    };
}

Deno.test('person row shows name, email, and Person badge',
() => {
    const rec = record();
    new IdentityRosterPresenter([
        {
            id: 'pnXmXrxOWayANgDLdCjuBw', kind: 'person',
            pii: {
                present: true, name: 'Ada',
                email: 'ada@x.io', phone: 'AjdvjuECVZEgZoFajaIEkg',
                bio: 'b',
            },
        },
    ]).render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-identity-id="pnXmXrxOWayANgDLdCjuBw"/);
    assertMatch(out, /list-detail-row/);
    assertMatch(out, /Ada/);
    assertMatch(out, /ada@x\.io/);
    assertMatch(out, /Person/);
});

Deno.test('named service shows its name and detail, not the id',
() => {
    const rec = record();
    new IdentityRosterPresenter([
        {
            id: 'syWUUcdBSbBgMwBiCrgbDw', kind: 'service',
            service: {
                named: true, name: 'Grok 4.3',
                detail: 'Fast reasoning model',
            },
        },
    ]).render(rec.container);
    const out = rec.html();
    assertMatch(out, /data-identity-id="syWUUcdBSbBgMwBiCrgbDw"/);
    assertMatch(out, /Service/);
    assertMatch(out, /Grok 4\.3/);
    assertMatch(out, /Fast reasoning model/);
});

Deno.test('unnamed service redacts to a label, not the id',
async () => {
    const { UNNAMED_SERVICE_NAME } = await import(
        '../client/identities.ts'
    );
    const rec = record();
    new IdentityRosterPresenter([
        {
            id: 'BhdhBLQPyktOCbdJzGsggg',
            kind: 'service',
            service: { named: false },
        },
    ]).render(rec.container);
    const out = rec.html();
    assertMatch(out, new RegExp(UNNAMED_SERVICE_NAME));
    assertNotMatch(
        out, />\s*BhdhBLQPyktOCbdJzGsggg\s*</,
    );
});

Deno.test('a person with no member PII reads Member without PII',
async () => {
    const { MEMBER_WITHOUT_PII_NAME } = await import(
        '../client/members-union.ts'
    );
    const rec = record();
    new IdentityRosterPresenter([
        {
            id: 'prBESZPjJDiuXCeZLmbiVw', kind: 'person',
            pii: { present: false },
        },
    ]).render(rec.container);
    assertMatch(
        rec.html(), new RegExp(MEMBER_WITHOUT_PII_NAME),
    );
});

Deno.test('a person with no email, or no member PII, reads the'
+ ' absent marker on the sub line', () => {
    const rows: readonly IdentityRosterRow[] = [
        {
            id: 'pnXmXrxOWayANgDLdCjuBw', kind: 'person',
            pii: {
                present: true, name: 'Ada', email: '', phone: '',
                bio: '',
            },
        },
        {
            id: 'prBESZPjJDiuXCeZLmbiVw', kind: 'person',
            pii: { present: false },
        },
    ];
    for (const row of rows) {
        const rec = record();
        new IdentityRosterPresenter([row]).render(rec.container);
        assertMatch(
            rec.html(),
            new RegExp(
                '<p class="list-detail-row-meta truncate">'
                + DISPLAY_ABSENT + '</p>',
            ),
            row.id,
        );
    }
});

Deno.test('renders an empty state when no identities', () => {
    const rec = record();
    new IdentityRosterPresenter([]).render(rec.container);
    assertMatch(rec.html(), /No identities/);
});
