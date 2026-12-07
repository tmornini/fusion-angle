import {
    assert,
    assertEquals,
    assertNotEquals,
    assertThrows,
} from '@std/assert';
import {
    FENCED_PAIR_COLUMNS,
    VISIBLE_PAIR_COLUMNS,
} from '../api/db.ts';
import { renderSchemaSvg } from '../web-app/app/schema-svg.ts';

// SCHEMA.svg draws each role's view of every column of
// fa_message_pairs from the schema of record. These read
// the picture through its cells' data- attributes.

function source(path: string): string {
    return Deno.readTextFileSync(
        new URL('../' + path, import.meta.url),
    );
}

const SOURCES = {
    typesSrc: source('shared/types.ts'),
    dbSrc: source('api/db.ts'),
    schemaSrc: source('api/schema-postgres.ts'),
};

const ALL_COLUMNS = [
    ...VISIBLE_PAIR_COLUMNS, ...FENCED_PAIR_COLUMNS,
];

interface Cell {
    mark: string;
    keyhole: string | undefined;
}

function cellsOf(svg: string): Map<string, Cell> {
    const cells = new Map<string, Cell>();
    for (const tag of svg.matchAll(/<g class="cell" ([^>]*)>/g)) {
        const attrs = new Map(
            [...tag[1]!.matchAll(/(data-[\w-]+)="([^"]*)"/g)]
                .map((a) => [a[1]!, a[2]!]),
        );
        cells.set(
            attrs.get('data-role') + ' '
                + attrs.get('data-column') + ' '
                + attrs.get('data-right'),
            {
                mark: attrs.get('data-mark')!,
                keyhole: attrs.get('data-keyhole'),
            },
        );
    }
    return cells;
}

function cell(
    cells: Map<string, Cell>,
    role: string, column: string, right: string,
): Cell {
    const found = cells.get(role + ' ' + column + ' ' + right);
    if (found === undefined) {
        throw new Error(
            'no cell: ' + role + ' ' + column + ' ' + right,
        );
    }
    return found;
}

// Replace text the source must hold, so an edit that
// misses fails the test instead of proving nothing.
function edit(src: string, from: string, to: string): string {
    assert(src.includes(from), 'source lacks: ' + from);
    return src.replace(from, to);
}

function quoted(names: readonly string[]): string {
    return names.map((n) => "'" + n + "'").join(', ');
}

function withColumnLists(
    visible: readonly string[], fenced: readonly string[],
): string {
    const visibleList = /VISIBLE_PAIR_COLUMNS = \[[^\]]*\]/;
    const fencedList = /FENCED_PAIR_COLUMNS = \[[^\]]*\]/;
    assert(visibleList.test(SOURCES.dbSrc));
    assert(fencedList.test(SOURCES.dbSrc));
    return SOURCES.dbSrc
        .replace(
            visibleList,
            'VISIBLE_PAIR_COLUMNS = [' + quoted(visible) + ']',
        )
        .replace(
            fencedList,
            'FENCED_PAIR_COLUMNS = [' + quoted(fenced) + ']',
        );
}

const cells = cellsOf(renderSchemaSvg(SOURCES));

Deno.test('fa_api writes each fenced column it cannot read', () => {
    for (const column of FENCED_PAIR_COLUMNS) {
        assertEquals(
            cell(cells, 'fa_api', column, 'read').mark,
            'redacted',
        );
        assertEquals(
            cell(cells, 'fa_api', column, 'write').mark,
            'granted',
        );
    }
});

Deno.test('fa_api reads and writes each visible column', () => {
    for (const column of VISIBLE_PAIR_COLUMNS) {
        assertEquals(cell(cells, 'fa_api', column, 'read'), {
            mark: 'granted', keyhole: undefined,
        });
        assertEquals(
            cell(cells, 'fa_api', column, 'write').mark,
            'granted',
        );
    }
});

Deno.test('fa_owner reads and writes every column', () => {
    for (const column of ALL_COLUMNS) {
        for (const right of ['read', 'write']) {
            assertEquals(cell(cells, 'fa_owner', column, right), {
                mark: 'granted', keyhole: undefined,
            });
        }
    }
    assertEquals(cells.size, ALL_COLUMNS.length * 4);
});

Deno.test('only response_secrets opens through a keyhole', () => {
    const keyholes = [...cells]
        .filter(([, c]) => c.keyhole !== undefined)
        .map(([key, c]) => key + ' ' + c.keyhole);
    assertEquals(keyholes, [
        'fa_api response_secrets read fa_credential_secrets',
    ]);
    const legend = /<g class="legend" data-legend="keyhole">[\s\S]*?<\/g>/
        .exec(renderSchemaSvg(SOURCES));
    assert(legend !== null, 'no keyhole legend');
    assert(legend[0].includes('fa_credential_secrets'));
});

Deno.test('each role has a rows line; PUBLIC has nothing', () => {
    const svg = renderSchemaSvg(SOURCES);
    const lines = new Map(
        [...svg.matchAll(
            /<g class="fence-line" data-role="(\w+)">([\s\S]*?)<\/g>/g,
        )].map((m) => [m[1]!, m[2]!]),
    );
    assertEquals([...lines.keys()], ['fa_owner', 'fa_api', 'PUBLIC']);
    assert(lines.get('fa_owner')!.includes('not FORCEd'));
    assert(lines.get('fa_api')!.includes('fa_api_select'));
    assert(lines.get('fa_api')!.includes('fa_api_insert'));
    assert(lines.get('PUBLIC')!.includes('nothing'));
});

Deno.test('a column moved to the fenced list is redacted', () => {
    const moved = 'response_hash';
    const before = cell(cells, 'fa_api', moved, 'read');
    const after = cell(
        cellsOf(renderSchemaSvg({
            ...SOURCES,
            dbSrc: withColumnLists(
                VISIBLE_PAIR_COLUMNS.filter((c) => c !== moved),
                [...FENCED_PAIR_COLUMNS, moved],
            ),
        })),
        'fa_api', moved, 'read',
    );
    assertEquals(before.mark, 'granted');
    assertEquals(after.mark, 'redacted');
    assertNotEquals(before, after);
});

function assertRenderThrows(
    sources: Partial<typeof SOURCES>, message: string,
): void {
    assertThrows(
        () => renderSchemaSvg({ ...SOURCES, ...sources }),
        Error,
        message,
    );
}

Deno.test('a column in both lists throws', () => {
    assertRenderThrows({
        dbSrc: withColumnLists(
            VISIBLE_PAIR_COLUMNS,
            [...FENCED_PAIR_COLUMNS, 'response_hash'],
        ),
    }, 'are not the columns of fa_message_pairs');
});

Deno.test('a column in neither list throws', () => {
    assertRenderThrows({
        dbSrc: withColumnLists(
            VISIBLE_PAIR_COLUMNS.filter((c) => c !== 'name'),
            FENCED_PAIR_COLUMNS,
        ),
    }, 'are not the columns of fa_message_pairs');
});

Deno.test('a policy with no caption throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'CREATE POLICY fa_api_insert ON',
            'CREATE POLICY fa_api_append ON',
        ),
    }, 'no caption for policy fa_api_append');
});

Deno.test('FORCE ROW LEVEL SECURITY throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'ENABLE ROW LEVEL SECURITY;',
            'ENABLE ROW LEVEL SECURITY;\n'
                + 'ALTER TABLE fa_message_pairs'
                + ' FORCE ROW LEVEL SECURITY;',
        ),
    }, 'FORCE ROW LEVEL SECURITY');
});

Deno.test('a column-scoped INSERT grant throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'GRANT INSERT ON fa_message_pairs',
            'GRANT INSERT (id) ON fa_message_pairs',
        ),
    }, 'column-scoped INSERT');
});

Deno.test('a grant the lanes cannot draw throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'GRANT INSERT ON fa_message_pairs',
            'GRANT INSERT, UPDATE ON fa_message_pairs',
        ),
    }, 'privilege the picture does not draw: UPDATE');
});

Deno.test('a grant to an unknown role throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'GRANT INSERT ON fa_message_pairs TO fa_api;',
            'GRANT INSERT ON fa_message_pairs TO fa_api;\n'
                + 'GRANT SELECT (id) ON fa_message_pairs'
                + ' TO fa_reporter;',
        ),
    }, 'granted to a role the picture does not know: fa_reporter');
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'GRANT INSERT ON fa_message_pairs TO fa_api;',
            'GRANT INSERT ON fa_message_pairs TO fa_api, PUBLIC;',
        ),
    }, 'granted to a role the picture does not know: PUBLIC');
});

Deno.test('a policy for an unknown role throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'FOR INSERT TO fa_api',
            'FOR INSERT TO fa_reporter',
        ),
    }, 'policy for a role the picture does not know: fa_reporter');
});

const MISSING: [string, string, string][] = [
    ['GRANT INSERT ON fa_message_pairs TO fa_api;', '',
        'missing: GRANT INSERT'],
    ['REVOKE ALL ON fa_message_pairs, fa_erasure_deletes',
        'REVOKE ALL ON fa_erasure_deletes',
        'missing: REVOKE ALL ON fa_message_pairs'],
    ['ALTER TABLE fa_message_pairs ENABLE ROW LEVEL SECURITY;', '',
        'missing: ALTER TABLE fa_message_pairs ENABLE'],
    ['CREATE POLICY fa_api_select', 'CREATE VIEW fa_api_select',
        'missing: CREATE POLICY fa_api_select'],
    ["'SET LOCAL ROLE fa_owner'", "''",
        'missing: SET LOCAL ROLE'],
];

for (const [from, to, message] of MISSING) {
    Deno.test('throws on ' + message, () => {
        assertRenderThrows({
            schemaSrc: edit(SOURCES.schemaSrc, from, to),
        }, message);
    });
}

Deno.test('a table-wide SELECT grant throws', () => {
    assertRenderThrows({
        schemaSrc: edit(
            SOURCES.schemaSrc,
            'GRANT INSERT ON fa_message_pairs TO fa_api;',
            'GRANT INSERT ON fa_message_pairs TO fa_api;\n'
                + 'GRANT SELECT ON fa_message_pairs TO fa_api;',
        ),
    }, 'privilege the picture does not draw: SELECT');
});
