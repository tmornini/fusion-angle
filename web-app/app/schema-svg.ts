// Derive SCHEMA.svg from the schema of record:
// api/db.ts (DbStores + TABLE_NAMES + TABLE_INDEXES),
// shared/types.ts (entity fields = columns), and
// api/schema-postgres.ts (PRIMARY KEY, CREATE INDEX,
// FOREIGN KEY). The schema is the source; this emits
// the picture. Run via ./bin/generate-schema-svg [--check].
//
// Deterministic — no clocks, no randomness, stable
// ordering — so `--check` can gate staleness.

interface Column {
    name: string;
    type: string;
    fk: string | null;
    pk: boolean;
}

interface IndexRow {
    name: string;
    method: string;
    opclass: string | null;
    keysDisplay: string;
    columns: string[];
}

interface FkEdge {
    fromTable: string;
    fromCol: string;
    toTable: string;
    toCol: string;
}

interface Table {
    name: string;
    entity: string;
    columns: Column[];
    secondaryIndexes: Set<string>;
    indexes: IndexRow[];
    fence: Fence | null;
}

// One role's view of the fenced table: a read cell and a
// write cell per column. A column outside `readable` is
// redacted; a definer function naming it is a keyhole.
interface Lane {
    role: string;
    writeLabel: string;
    readable: Set<string>;
    keyholes: Map<string, string[]>;
}

interface FenceLine {
    role: string;
    text: string;
}

interface Fence {
    lanes: Lane[];
    keyholeFunctions: string[];
    lines: FenceLine[];
}

const INDEX_FILL: Record<string, string> = {
    pk: 'hsl(217 45% 15%)',
    document: 'hsl(217 36% 46%)',
    collection: 'hsl(173 42% 32%)',
    succession: 'hsl(32 70% 42%)',
    request_id: 'hsl(262 40% 46%)',
    body: 'hsl(350 48% 44%)',
};

function indexFill(name: string): string {
    const fill = INDEX_FILL[name];
    if (fill === undefined) {
        throw new Error('unknown index color: ' + name);
    }
    return fill;
}

function matchParens(
    src: string, open: number,
): { inner: string; end: number } {
    if (src[open] !== '(') {
        throw new Error('expected ( at ' + open);
    }
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        const ch = src[i];
        if (ch === '(') depth++;
        else if (ch === ')') {
            depth--;
            if (depth === 0) {
                return {
                    inner: src.slice(open + 1, i),
                    end: i,
                };
            }
        }
    }
    throw new Error('unterminated ( at ' + open);
}

function splitTopLevel(
    src: string, sep: string,
): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === sep && depth === 0) {
            out.push(src.slice(start, i));
            start = i + sep.length;
        }
    }
    out.push(src.slice(start));
    return out;
}

// Branded id types that name their home table. A detail row whose
// own `id` carries one of these is a shared-primary-key reference
// to that parent (human_members.id: MemberId -> members).
const BRAND_TABLE: Record<string, string> = {
    MemberId: 'members',
    RecordId: 'records',
    RecordAttributeId: 'record_attributes',
    FlowRecordId: 'flow_records',
    ObjectiveId: 'objectives',
};

function sliceBlock(src: string, opener: string): string {
    const start = src.indexOf(opener);
    if (start < 0) throw new Error('not found: ' + opener);
    const from = src.indexOf('{', start);
    let depth = 0;
    for (let i = from; i < src.length; i++) {
        const ch = src[i];
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return src.slice(from + 1, i);
        }
    }
    throw new Error('unterminated: ' + opener);
}

function camelToSnake(s: string): string {
    return s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
}

function parseTableNames(src: string): string[] {
    const at = src.indexOf('TABLE_NAMES = [');
    const arr = src.slice(at, src.indexOf(']', at));
    const names: string[] = [];
    const re = /'([a-z_]+)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(arr)) !== null) names.push(m[1]!);
    return names;
}

// A store with no type argument draws the row its append
// writes: the `Omit<Row, 'id'>` its interface names.
function writtenRowOf(src: string, store: string): string {
    const written = sliceBlock(
        src, 'export interface ' + store + ' {',
    ).match(/Omit<\s*(\w+)\s*,\s*'id'\s*>/);
    if (written === null) {
        throw new Error('no written row in ' + store);
    }
    return written[1]!;
}

function parseStores(
    src: string,
): { table: string; entity: string }[] {
    const flat = sliceBlock(
        src, 'export interface DbStores {',
    ).replace(/\s+/g, ' ');
    const out: { table: string; entity: string }[] = [];
    const reStore = new RegExp(
        '(\\w+)\\s*:\\s*(EntityStore|SingletonStore)\\b'
        + '(?:\\s*<\\s*(\\w+)\\s*>)?',
        'g',
    );
    let m: RegExpExecArray | null;
    while ((m = reStore.exec(flat)) !== null) {
        const property = m[1]!;
        out.push({
            table: property === 'messagePairs'
                ? 'fa_message_pairs'
                : camelToSnake(property),
            entity: m[3] ?? writtenRowOf(src, m[2]!),
        });
    }
    const reState = /(\w+)\s*:\s*StateStore\b/g;
    while ((m = reState.exec(flat)) !== null) {
        out.push({
            table: camelToSnake(m[1]!),
            entity: 'StateEntity',
        });
    }
    return out;
}

function parseFields(
    src: string, entity: string,
): { name: string; type: string }[] {
    const body = sliceBlock(
        src, 'export interface ' + entity + ' {',
    );
    const fields: { name: string; type: string }[] = [];
    for (const raw of body.split('\n')) {
        const line = raw.trim();
        if (line === '' || line.startsWith('//')) continue;
        const m = line.match(/^(\w+)\??\s*:\s*([^;]+);/);
        if (m) fields.push({ name: m[1]!, type: m[2]!.trim() });
    }
    return fields;
}

function displayType(type: string): string {
    if (/Id$/.test(type)) return 'id';
    if (type === 'string') return 'text';
    if (type === 'number') return 'num';
    if (type === 'boolean') return 'bool';
    if (/^Json/.test(type)) return 'json';
    return type;
}

function fkTarget(
    col: string, type: string, table: string,
    tables: Set<string>,
): string | null {
    if (col === 'id') {
        const t = BRAND_TABLE[type];
        return t && t !== table ? t : null;
    }
    if (!col.endsWith('_id')) return null;
    const target = col.slice(0, -3) + 's';
    return tables.has(target) ? target : null;
}

function parseTableIndexes(
    src: string,
): Map<string, string[]> {
    const opener = 'export const TABLE_INDEXES';
    if (src.indexOf(opener) < 0) {
        throw new Error('not found: TABLE_INDEXES');
    }
    const body = sliceBlock(src, opener);
    const out = new Map<string, string[]>();
    const tableRe = /(\w+)\s*:\s*\[/g;
    let m: RegExpExecArray | null;
    while ((m = tableRe.exec(body)) !== null) {
        const open = body.indexOf('[', m.index);
        let depth = 0;
        let close = -1;
        for (let i = open; i < body.length; i++) {
            if (body[i] === '[') depth++;
            else if (body[i] === ']') {
                depth--;
                if (depth === 0) {
                    close = i;
                    break;
                }
            }
        }
        if (close < 0) {
            throw new Error(
                'unterminated TABLE_INDEXES list: '
                + m[1],
            );
        }
        const list = body.slice(open + 1, close);
        const cols: string[] = [];
        const itemRe = new RegExp(
            "\\{\\s*column:\\s*'([a-z_]+)'\\s*,"
            + "\\s*unique:\\s*true\\s*\\}"
            + "|'([a-z_]+)'",
            'g',
        );
        let sm: RegExpExecArray | null;
        while ((sm = itemRe.exec(list)) !== null) {
            cols.push((sm[1] || sm[2])!);
        }
        out.set(m[1]!, cols);
        tableRe.lastIndex = close;
    }
    return out;
}

function parseCreateTableBodies(
    src: string,
): Map<string, string> {
    const out = new Map<string, string>();
    const re =
        /CREATE TABLE IF NOT EXISTS (\w+)\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
        const open = m.index + m[0].length - 1;
        const { inner, end } = matchParens(src, open);
        out.set(m[1]!, inner);
        re.lastIndex = end + 1;
    }
    return out;
}

function parsePrimaryKeyColumns(body: string): string[] {
    const tableLevel = body.match(
        /(?:CONSTRAINT\s+\w+\s+)?PRIMARY KEY\s*\(([^)]+)\)/,
    );
    if (tableLevel) {
        return tableLevel[1]!.split(',').map((s) =>
            s.trim().replace(/"/g, ''));
    }
    const cols: string[] = [];
    const lineRe = new RegExp(
        '^\\s+("?[A-Za-z_][A-Za-z0-9_]*"?)\\s+'
        + '[^\\n]*PRIMARY KEY',
        'gm',
    );
    let m: RegExpExecArray | null;
    while ((m = lineRe.exec(body)) !== null) {
        cols.push(m[1]!.replace(/"/g, ''));
    }
    return cols;
}

function depth0Tokens(item: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    let inTok = false;
    for (let i = 0; i <= item.length; i++) {
        const ch = item[i] ?? ' ';
        const ws = ch === ' ' || ch === '\n'
            || ch === '\t';
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (depth === 0 && ws) {
            if (inTok) {
                out.push(item.slice(start, i).trim());
                inTok = false;
            }
        } else if (!inTok && !ws) {
            start = i;
            inTok = true;
        }
    }
    return out.filter((t) => t !== '');
}

interface ParsedIndex {
    table: string;
    rawName: string;
    name: string;
    method: string;
    opclass: string | null;
    keysDisplay: string;
    keyIdents: string[];
}

function parseCreateIndexes(src: string): ParsedIndex[] {
    const declared = [
        ...src.matchAll(/CREATE (?:UNIQUE )?INDEX\b/g),
    ].length;
    const out: ParsedIndex[] = [];
    const headRe = new RegExp(
        'CREATE (UNIQUE )?INDEX IF NOT EXISTS '
            + '(\\w+)\\s+ON\\s+(\\w+)',
        'g',
    );
    let m: RegExpExecArray | null;
    while ((m = headRe.exec(src)) !== null) {
        const unique = Boolean(m[1]);
        const rawName = m[2]!;
        const table = m[3]!;
        let i = m.index + m[0].length;
        const ws = (n: number): number => {
            while (
                src[n] === ' ' || src[n] === '\n'
                || src[n] === '\t'
            ) n++;
            return n;
        };
        i = ws(i);
        let method = 'btree';
        const using = /^USING\s+(\w+)/i.exec(
            src.slice(i),
        );
        if (using) {
            method = using[1]!.toLowerCase();
            i = ws(i + using[0].length);
        }
        if (src[i] !== '(') {
            throw new Error(
                'expected key list for index '
                + rawName,
            );
        }
        const { inner, end } = matchParens(src, i);
        const items = splitTopLevel(inner, ',')
            .map((s) => s.trim())
            .filter((s) => s !== '');
        const displays: string[] = [];
        let opclass: string | null = null;
        const idents: string[] = [];
        const identRe = /[A-Za-z_][A-Za-z0-9_]*/g;
        for (const item of items) {
            const toks = depth0Tokens(item);
            let expr = item;
            if (toks.length >= 2) {
                opclass = toks[toks.length - 1]!;
                expr = toks.slice(0, -1).join(' ');
            }
            displays.push(expr);
            identRe.lastIndex = 0;
            let im: RegExpExecArray | null;
            while (
                (im = identRe.exec(expr)) !== null
            ) {
                idents.push(im[0]);
            }
        }
        if (unique) method = 'unique ' + method;
        const prefix = table + '_';
        if (!rawName.startsWith(prefix)) {
            throw new Error(
                'index name missing table prefix: '
                + rawName,
            );
        }
        const name = rawName.slice(prefix.length);
        if (name === '') {
            throw new Error(
                'index name is only table prefix: '
                + rawName,
            );
        }
        out.push({
            table,
            rawName,
            name,
            method,
            opclass,
            keysDisplay: displays.join(', '),
            keyIdents: idents,
        });
        headRe.lastIndex = end + 1;
    }
    if (out.length !== declared) {
        throw new Error(
            'CREATE INDEX parse count '
            + out.length + ' != ' + declared,
        );
    }
    return out;
}

function parseForeignKeys(
    bodies: Map<string, string>,
): FkEdge[] {
    const edges: FkEdge[] = [];
    const re = new RegExp(
        'FOREIGN KEY\\s*\\(([^)]+)\\)\\s*'
        + 'REFERENCES\\s+(\\w+)\\s*\\(([^)]+)\\)',
        'g',
    );
    for (const [fromTable, body] of bodies) {
        let m: RegExpExecArray | null;
        const local = new RegExp(re.source, 'g');
        while ((m = local.exec(body)) !== null) {
            const fromCols = m[1]!.split(',').map(
                (s) => s.trim(),
            );
            const toTable = m[2]!;
            const toCols = m[3]!.split(',').map(
                (s) => s.trim(),
            );
            if (fromCols.length !== toCols.length) {
                throw new Error(
                    'FK column count mismatch on '
                    + fromTable,
                );
            }
            for (let i = 0; i < fromCols.length; i++) {
                edges.push({
                    fromTable,
                    fromCol: fromCols[i]!,
                    toTable,
                    toCol: toCols[i]!,
                });
            }
        }
    }
    return edges;
}

// Rank each table by its longest foreign-key chain: roots (no
// outgoing FK) sit at rank 0, their referrers at rank 1, and so
// on. Relaxation is capped at one pass per table so any cycle
// resolves to a finite, deterministic rank rather than looping.
function computeRanks(tables: Table[]): Map<string, number> {
    const refs = new Map<string, string[]>();
    for (const t of tables) {
        const out = t.columns
            .filter((c) => c.fk && c.fk !== t.name)
            .map((c) => c.fk!);
        refs.set(t.name, [...new Set(out)]);
    }
    const rank = new Map<string, number>();
    for (const t of tables) rank.set(t.name, 0);
    for (let i = 0; i < tables.length; i++) {
        let changed = false;
        for (const t of tables) {
            let best = 0;
            for (const r of refs.get(t.name)!) {
                best = Math.max(best, (rank.get(r) ?? 0) + 1);
            }
            if (best > rank.get(t.name)!) {
                rank.set(t.name, best);
                changed = true;
            }
        }
        if (!changed) break;
    }
    return rank;
}

// The fence (SCHEMA.md `## The fence`): what each role may
// read and write of the fenced table, read from the GRANTs,
// REVOKEs, policies, and definer functions that build it.
// A mark the source cannot back throws instead of drawing.
const FENCED_TABLE = 'fa_message_pairs';
const FENCED_COLUMNS = 'FENCED_PAIR_COLUMNS';
const API_ROLE = 'fa_api';
const PUBLIC_ROLE = 'PUBLIC';

const POLICY_CAPTION: Record<string, string> = {
    fa_api_select:
        'hides a pii or profile pair older than its DELETE',
    fa_api_insert: 'admits every insert',
};

function policyCaption(name: string): string {
    const caption = POLICY_CAPTION[name];
    if (caption === undefined) {
        throw new Error('no caption for policy ' + name);
    }
    return caption;
}

function identifier(name: string): RegExp {
    return new RegExp(
        '(?<![A-Za-z0-9_])' + name + '(?![A-Za-z0-9_])',
    );
}

function oneLine(s: string): string {
    return s.replace(/\s+/g, ' ').trim();
}

function parseColumnList(src: string, name: string): string[] {
    const list = new RegExp(
        'export const ' + name + ' = \\[([^\\]]*)\\]',
    ).exec(src);
    if (list === null) throw new Error('not found: ' + name);
    const body = list[1]!;
    if (body.replace(/'[a-z_]+'|[\s,]/g, '') !== '') {
        throw new Error('not a list of column names: ' + name);
    }
    return [...body.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
}

// The text of a string constant in src: its quoted
// literals and the constants it names, joined by `+`.
function resolveConstant(src: string, name: string): string {
    const head = new RegExp(
        '\\bconst ' + name + '\\s*=\\s*',
    ).exec(src);
    if (head === null) throw new Error('not found: ' + name);
    let i = head.index + head[0].length;
    let text = '';
    for (;;) {
        const quote = src[i];
        if (quote === "'" || quote === '"') {
            const end = src.indexOf(quote, i + 1);
            const literal = src.slice(i + 1, end);
            if (end < 0 || /[\\\n]/.test(literal)) {
                throw new Error('cannot resolve ' + name);
            }
            text += literal;
            i = end + 1;
        } else {
            const ref = /^[A-Za-z_]\w*/.exec(src.slice(i));
            if (ref === null) {
                throw new Error('cannot resolve ' + name);
            }
            text += resolveConstant(src, ref[0]);
            i += ref[0].length;
        }
        const next = /^\s*([+;])\s*/.exec(src.slice(i));
        if (next === null) {
            throw new Error('cannot resolve ' + name);
        }
        if (next[1] === ';') return text;
        i += next[0].length;
    }
}

// Where the SQL statement at `from` ends: its `;` outside
// quotes and $$ bodies, or its template's closing backtick.
function statementEnd(src: string, from: number): number {
    let dollar = false;
    let quoted = false;
    for (let i = from; i < src.length; i++) {
        const ch = src[i];
        if (!quoted && src.startsWith('$$', i)) {
            dollar = !dollar;
            i++;
        } else if (!dollar && ch === "'") {
            quoted = !quoted;
        } else if (
            !dollar && !quoted && (ch === ';' || ch === '`')
        ) {
            return i;
        }
    }
    throw new Error('unterminated statement at ' + from);
}

// Each column a SECURITY DEFINER function's body names
// reads with the owner's rights: the functions, by column.
function definerKeyholes(
    schemaSrc: string, redacted: string[],
): Map<string, string[]> {
    const keyholes = new Map<string, string[]>();
    const re = /CREATE (?:OR REPLACE )?FUNCTION\s+(\w+)/g;
    for (const m of schemaSrc.matchAll(re)) {
        const statement = schemaSrc.slice(
            m.index, statementEnd(schemaSrc, m.index),
        );
        if (!/\bSECURITY DEFINER\b/.test(statement)) continue;
        const fn = m[1]!;
        const body = statement.replace(
            /\$\{([^}]*)\}/g,
            (_, ref: string) => {
                if (!/^\w+$/.test(ref)) {
                    throw new Error(
                        'cannot resolve ${' + ref + '} in ' + fn,
                    );
                }
                return resolveConstant(schemaSrc, ref);
            },
        );
        for (const column of redacted) {
            if (!identifier(column).test(body)) continue;
            const fns = keyholes.get(column);
            if (fns === undefined) keyholes.set(column, [fn]);
            else fns.push(fn);
        }
    }
    return keyholes;
}

interface Privilege {
    at: number;
    privileges: string;
    objects: string;
    roles: string[];
}

// Each `VERB privileges ON objects TO|FROM roles;` in src;
// one that does not parse throws.
function parsePrivileges(
    src: string, verb: 'GRANT' | 'REVOKE',
): Privilege[] {
    const declared = [
        ...src.matchAll(new RegExp('\\b' + verb + '\\b', 'g')),
    ].length;
    const re = new RegExp(
        '\\b' + verb + '\\s+([^;]*?)\\s+ON\\s+([^;]*?)\\s+'
            + (verb === 'GRANT' ? 'TO' : 'FROM')
            + '\\s+([^;]*?);',
        'g',
    );
    const out = [...src.matchAll(re)].map((m) => ({
        at: m.index,
        privileges: oneLine(m[1]!),
        objects: oneLine(m[2]!),
        roles: m[3]!.split(',').map(oneLine),
    }));
    if (out.length !== declared) {
        throw new Error(
            verb + ' parse count ' + out.length
            + ' != ' + declared,
        );
    }
    return out;
}

function onFencedTable(objects: string): boolean {
    return /\bALL TABLES\b/.test(objects)
        || objects.split(',').some((o) =>
            o.trim().replace(/^TABLE\s+/, '') === FENCED_TABLE);
}

// fa_api's whole grant: INSERT on every column and SELECT
// on the columns of one list in dbSrc, after a REVOKE ALL
// from PUBLIC and fa_api. Returns that list and the REVOKE.
function parseApiGrant(
    dbSrc: string, schemaSrc: string,
): { readable: string[]; revoke: Privilege } {
    const revoke = parsePrivileges(schemaSrc, 'REVOKE').find(
        (r) => r.privileges === 'ALL'
            && onFencedTable(r.objects)
            && r.roles.includes(PUBLIC_ROLE)
            && r.roles.includes(API_ROLE),
    );
    if (revoke === undefined) {
        throw new Error(
            'missing: REVOKE ALL ON ' + FENCED_TABLE
            + ' FROM ' + PUBLIC_ROLE + ', ' + API_ROLE,
        );
    }
    let insert = false;
    let readable: string[] | null = null;
    const grants = parsePrivileges(schemaSrc, 'GRANT')
        .filter((g) => onFencedTable(g.objects));
    for (const grant of grants) {
        for (const role of grant.roles) {
            if (role !== API_ROLE) {
                throw new Error(
                    FENCED_TABLE + ' is granted to a role the'
                    + ' picture does not know: ' + role,
                );
            }
        }
        if (grant.at < revoke.at) {
            throw new Error(
                'a GRANT on ' + FENCED_TABLE
                + ' precedes its REVOKE ALL',
            );
        }
        const list = splitTopLevel(grant.privileges, ',');
        for (const privilege of list.map(oneLine)) {
            const select = /^SELECT \(\$\{(\w+)\.join\(', '\)\}\)$/
                .exec(privilege);
            if (privilege === 'INSERT' && !insert) {
                insert = true;
            } else if (/^INSERT ?\(/.test(privilege)) {
                throw new Error(
                    'column-scoped INSERT on ' + FENCED_TABLE,
                );
            } else if (select !== null && readable === null) {
                readable = parseColumnList(dbSrc, select[1]!);
            } else {
                throw new Error(
                    'privilege the picture does not draw: '
                    + privilege,
                );
            }
        }
    }
    if (!insert) {
        throw new Error(
            'missing: GRANT INSERT ON ' + FENCED_TABLE
            + ' TO ' + API_ROLE,
        );
    }
    if (readable === null) {
        throw new Error(
            'missing: GRANT SELECT (columns) ON '
            + FENCED_TABLE + ' TO ' + API_ROLE,
        );
    }
    return { readable, revoke };
}

// The fenced table's policies, in source order, each for
// fa_api and each captioned; a captioned one absent throws.
function parsePolicies(schemaSrc: string): string[] {
    const declared = [
        ...schemaSrc.matchAll(/\bCREATE POLICY\b/g),
    ].length;
    const re = /CREATE POLICY (\w+) ON (\w+)\s+FOR \w+\s+TO (\w+)\s/g;
    const parsed = [...schemaSrc.matchAll(re)];
    if (parsed.length !== declared) {
        throw new Error(
            'CREATE POLICY parse count ' + parsed.length
            + ' != ' + declared,
        );
    }
    const names: string[] = [];
    for (const m of parsed) {
        if (m[2] !== FENCED_TABLE) continue;
        if (m[3] !== API_ROLE) {
            throw new Error(
                'policy for a role the picture does not know: '
                + m[3],
            );
        }
        policyCaption(m[1]!);
        names.push(m[1]!);
    }
    for (const name of Object.keys(POLICY_CAPTION)) {
        if (!names.includes(name)) {
            throw new Error('missing: CREATE POLICY ' + name);
        }
    }
    return names;
}

function buildFence(
    table: Table, dbSrc: string, schemaSrc: string,
): Fence {
    const owner = /SET LOCAL ROLE (\w+)/.exec(schemaSrc);
    if (owner === null) {
        throw new Error('missing: SET LOCAL ROLE');
    }
    const enable = 'ALTER TABLE ' + FENCED_TABLE
        + ' ENABLE ROW LEVEL SECURITY';
    if (!schemaSrc.includes(enable)) {
        throw new Error('missing: ' + enable);
    }
    if (schemaSrc.includes('FORCE ROW LEVEL SECURITY')) {
        throw new Error(
            'FORCE ROW LEVEL SECURITY binds ' + owner[1]
            + ', which the picture draws unbound',
        );
    }
    const { readable, revoke } = parseApiGrant(
        dbSrc, schemaSrc,
    );
    const columns = table.columns.map((c) => c.name);
    const fenced = parseColumnList(dbSrc, FENCED_COLUMNS);
    const listed = [...readable, ...fenced].sort();
    if (listed.join() !== [...columns].sort().join()) {
        throw new Error(
            'readable and fenced columns are not the columns'
            + ' of ' + FENCED_TABLE,
        );
    }
    const redacted = columns.filter(
        (c) => !readable.includes(c),
    );
    const keyholes = definerKeyholes(schemaSrc, redacted);
    const policies = parsePolicies(schemaSrc);
    return {
        lanes: [
            {
                role: owner[1]!,
                writeLabel: 'write',
                readable: new Set(columns),
                keyholes: new Map(),
            },
            {
                role: API_ROLE,
                writeLabel: 'insert',
                readable: new Set(readable),
                keyholes,
            },
        ],
        keyholeFunctions: [
            ...new Set([...keyholes.values()].flat()),
        ],
        lines: [
            {
                role: owner[1]!,
                text: 'rows: every row; it owns the table, and'
                    + ' row security is ENABLEd, not FORCEd',
            },
            {
                role: API_ROLE,
                text: 'rows: ' + policies.map(
                    (p) => p + ' ' + policyCaption(p),
                ).join('; '),
            },
            {
                role: PUBLIC_ROLE,
                text: 'and every other role: nothing; REVOKE ALL'
                    + ' FROM ' + revoke.roles.join(', '),
            },
        ],
    };
}

const HEADER_H = 26;
const ROW_H = 28;
const SIDECAR_ROW_H = 18;
const TEXT_INSET_X = 10;
const HEADER_BASELINE_Y = 18;
const COL_GAP = 96;
const ROW_GAP = 30;
const PAD_LEFT = 56;
const PAD_RIGHT = 40;
const PAD_Y = 40;
const LEFT_RAIL_X = 28;
const MAX_PER_COL = 6;
const SECONDARY_INDEX_W = 22;
const TYPE_GAP = 8;
const RAIL_W = 12;
const RAIL_PAD = 6;
const CONNECTOR_W = 28;
const CHAR_W = 7;
const NAME_PAD = 8;
const KEYS_GAP = 16;
const LANE_CELL_W = 28;
const LANE_GAP = 12;
const LANE_ROLE_GAP = 8;
const LANE_RULE_INSET = 4;
const LANE_CAPTION_H = 30;
const LANE_ROLE_RISE = 16;
const LANE_RIGHT_RISE = 4;
const GRANT_R = 3;
const REDACTION_W = 20;
const REDACTION_H = 14;
const FENCE_ROW_H = 20;
const FENCE_LABEL_W = 64;

function textW(s: string): number {
    return s.length * CHAR_W;
}

function lanesWidth(t: Table): number {
    if (t.fence === null) return 0;
    const n = t.fence.lanes.length;
    return LANE_GAP + n * 2 * LANE_CELL_W
        + (n - 1) * LANE_ROLE_GAP;
}

function captionHeight(t: Table): number {
    return t.fence === null ? 0 : LANE_CAPTION_H;
}

interface LegendEntry {
    key: string;
    granted: boolean;
    keyhole: boolean;
    text: string;
}

function legendOf(fence: Fence): LegendEntry[] {
    const entries: LegendEntry[] = [
        {
            key: 'granted',
            granted: true,
            keyhole: false,
            text: 'granted: the role holds this right on the'
                + ' column',
        },
        {
            key: 'redacted',
            granted: false,
            keyhole: false,
            text: 'redacted: the role cannot read the column',
        },
    ];
    if (fence.keyholeFunctions.length > 0) {
        entries.push({
            key: 'keyhole',
            granted: false,
            keyhole: true,
            text: 'keyhole: redacted, yet SECURITY DEFINER '
                + fence.keyholeFunctions
                    .map((f) => f + '()').join(', ')
                + ' reads it narrowly',
        });
    }
    return entries;
}

function fencePanelWidth(fence: Fence): number {
    let textMax = 0;
    for (const e of legendOf(fence)) {
        textMax = Math.max(textMax, textW(e.text));
    }
    for (const line of fence.lines) {
        textMax = Math.max(textMax, textW(line.text));
    }
    return TEXT_INSET_X + FENCE_LABEL_W + NAME_PAD
        + textMax + TEXT_INSET_X;
}

function fencePanelHeight(fence: Fence): number {
    const rows = legendOf(fence).length + fence.lines.length;
    return HEADER_H + rows * FENCE_ROW_H;
}

function indexLeft(idx: IndexRow): string {
    return idx.opclass
        ? idx.name + ' ' + idx.method + ' '
            + idx.opclass
        : idx.name + ' ' + idx.method;
}

function tableWidth(t: Table): number {
    let nameW = 0;
    let typeW = 0;
    for (const c of t.columns) {
        nameW = Math.max(nameW, textW(c.name));
        typeW = Math.max(typeW, textW(c.type));
    }
    const railsW = t.indexes.length * RAIL_W;
    return TEXT_INSET_X + SECONDARY_INDEX_W + nameW
        + TYPE_GAP + typeW + RAIL_PAD + railsW
        + lanesWidth(t) + TEXT_INSET_X;
}

function sidecarWidth(t: Table): number {
    let left = 0;
    let right = 0;
    for (const idx of t.indexes) {
        left = Math.max(left, textW(indexLeft(idx)));
        right = Math.max(right, textW(idx.keysDisplay));
    }
    return TEXT_INSET_X + RAIL_W + NAME_PAD
        + left + KEYS_GAP + right + TEXT_INSET_X;
}

function tableHeight(t: Table): number {
    return HEADER_H + t.columns.length * ROW_H;
}

function sidecarHeight(t: Table): number {
    return HEADER_H + t.indexes.length * SIDECAR_ROW_H;
}

interface Placed {
    table: Table;
    x: number;
    y: number;
    w: number;
    h: number;
    sidecarX: number;
    sidecarY: number;
    sidecarW: number;
    sidecarH: number;
}

function layout(
    tables: Table[],
): {
    placed: Map<string, Placed>;
    width: number;
    height: number;
} {
    const rank = computeRanks(tables);
    const byRank = new Map<number, Table[]>();
    for (const t of tables) {
        const r = rank.get(t.name)!;
        const list = byRank.get(r);
        if (list) list.push(t);
        else byRank.set(r, [t]);
    }
    for (const list of byRank.values()) {
        list.sort((a, b) => (a.name < b.name ? -1 : 1));
    }
    const ranks = [...byRank.keys()].sort(
        (a, b) => a - b,
    );
    const placed = new Map<string, Placed>();
    let bottom = 0;
    let x = PAD_LEFT;
    let vcol = 0;
    for (const r of ranks) {
        const list = byRank.get(r)!;
        for (let i = 0; i < list.length; i += MAX_PER_COL) {
            const chunk = list.slice(
                i, i + MAX_PER_COL,
            );
            let slotW = 0;
            for (const t of chunk) {
                slotW = Math.max(
                    slotW,
                    tableWidth(t) + CONNECTOR_W
                    + sidecarWidth(t),
                );
            }
            let y = PAD_Y;
            for (const t of chunk) {
                const w = tableWidth(t);
                const h = tableHeight(t);
                const sw = sidecarWidth(t);
                const sh = sidecarHeight(t);
                const bodyY = y + captionHeight(t);
                const bodyH = Math.max(h, sh);
                const tableY = bodyY + (bodyH - h) / 2;
                const sidecarY = bodyY + (bodyH - sh) / 2;
                placed.set(t.name, {
                    table: t,
                    x,
                    y: tableY,
                    w,
                    h,
                    sidecarX: x + w + CONNECTOR_W,
                    sidecarY,
                    sidecarW: sw,
                    sidecarH: sh,
                });
                y = bodyY + bodyH + ROW_GAP;
            }
            bottom = Math.max(bottom, y - ROW_GAP);
            x += slotW + COL_GAP;
            vcol++;
        }
    }
    const width = vcol === 0
        ? PAD_LEFT + PAD_RIGHT
        : x - COL_GAP + PAD_RIGHT;
    return { placed, width, height: bottom + PAD_Y };
}

function esc(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function rowMid(tableY: number, i: number): number {
    return tableY + HEADER_H + i * ROW_H + ROW_H / 2;
}

function columnIndex(
    t: Table, col: string,
): number {
    const i = t.columns.findIndex(
        (c) => c.name === col,
    );
    if (i < 0) {
        throw new Error(
            'FK column missing: ' + t.name + '.' + col,
        );
    }
    return i;
}

function renderBox(p: Placed, parts: string[]): void {
    const { table: t, x, y, w, h } = p;
    const railsW = t.indexes.length * RAIL_W;
    const railsLeft = x + w - TEXT_INSET_X - lanesWidth(t)
        - railsW;
    const typeX = railsLeft - RAIL_PAD;
    const nameX = x + TEXT_INSET_X + SECONDARY_INDEX_W;
    const markX = x + TEXT_INSET_X;
    parts.push(
        `  <g class="table">`,
        `    <rect class="box" x="${x}" y="${y}" `
        + `width="${w}" height="${h}" rx="6" />`,
        `    <rect class="head" x="${x}" y="${y}" `
        + `width="${w}" height="${HEADER_H}" rx="6" />`,
        `    <text class="thead" x="${x + TEXT_INSET_X}" `
        + `y="${y + HEADER_BASELINE_Y}">${esc(t.name)}`
        + `</text>`,
    );
    t.columns.forEach((c, i) => {
        const cy = rowMid(y, i);
        const cls = c.pk ? 'pk' : c.fk ? 'fk' : 'col';
        if (t.secondaryIndexes.has(c.name)) {
            parts.push(
                `    <text class="secondary-index" x="${markX}" `
                + `y="${cy}">▸</text>`,
            );
        }
        parts.push(
            `    <text class="${cls}" x="${nameX}" `
            + `y="${cy}">${esc(c.name)}</text>`,
            `    <text class="type" x="${typeX}" `
            + `y="${cy}">${esc(c.type)}</text>`,
        );
        t.indexes.forEach((idx, ri) => {
            if (!idx.columns.includes(c.name)) return;
            const dx = railsLeft + ri * RAIL_W
                + RAIL_W / 2;
            const wt = idx.name === 'pk'
                ? ' diamond-pk' : '';
            parts.push(
                `    <text class="diamond${wt}" `
                + `x="${dx}" y="${cy}" fill="`
                + `${indexFill(idx.name)}">◆</text>`,
            );
        });
    });
    if (t.fence !== null) {
        renderLanes(p, t.fence, railsLeft + railsW, parts);
    }
    parts.push(`  </g>`);
}

// A granted right is a dot; a column the role cannot read
// is a solid bar, as on a censored page, and a bar a
// definer function opens is pierced by a keyhole.
function markGlyph(
    granted: boolean, keyhole: boolean,
    cx: number, cy: number, indent: string,
): string[] {
    if (granted) {
        return [
            `${indent}<circle class="grant" cx="${cx}" `
            + `cy="${cy}" r="${GRANT_R}" />`,
        ];
    }
    const bar = `${indent}<rect class="redaction" `
        + `x="${cx - REDACTION_W / 2}" `
        + `y="${cy - REDACTION_H / 2}" width="${REDACTION_W}" `
        + `height="${REDACTION_H}" rx="1" />`;
    if (!keyhole) return [bar];
    return [
        bar,
        `${indent}<circle class="keyhole" cx="${cx}" `
        + `cy="${cy - 2}" r="2.5" />`,
        `${indent}<path class="keyhole" `
        + `d="M ${cx - 1.5} ${cy + 4.5} h 3 l -1 -5.5 h -1 z" />`,
    ];
}

function renderCell(
    lane: Lane, column: string, right: 'read' | 'write',
    cx: number, cy: number, parts: string[],
): void {
    const granted = right === 'write'
        || lane.readable.has(column);
    const opened = right === 'read'
        ? lane.keyholes.get(column) : undefined;
    const keyholeAttr = opened === undefined
        ? '' : ` data-keyhole="${opened.join(' ')}"`;
    parts.push(
        `    <g class="cell" data-role="${esc(lane.role)}" `
        + `data-column="${column}" data-right="${right}" `
        + `data-mark="${granted ? 'granted' : 'redacted'}"`
        + `${keyholeAttr}>`,
        ...markGlyph(
            granted, opened !== undefined, cx, cy, '      ',
        ),
        '    </g>',
    );
}

function renderLanes(
    p: Placed, fence: Fence, railsRight: number,
    parts: string[],
): void {
    const { table: t, y, h } = p;
    fence.lanes.forEach((lane, li) => {
        const left = railsRight + LANE_GAP
            + li * (2 * LANE_CELL_W + LANE_ROLE_GAP);
        const readX = left + LANE_CELL_W / 2;
        const writeX = readX + LANE_CELL_W;
        parts.push(
            `    <path class="lane-rule" `
            + `d="M ${left - LANE_RULE_INSET} `
            + `${y + HEADER_H} V ${y + h}" />`,
            `    <text class="lane-role" x="${left + LANE_CELL_W}" `
            + `y="${y - LANE_ROLE_RISE}">${esc(lane.role)}</text>`,
            `    <text class="lane-right" x="${readX}" `
            + `y="${y - LANE_RIGHT_RISE}">read</text>`,
            `    <text class="lane-right" x="${writeX}" `
            + `y="${y - LANE_RIGHT_RISE}">`
            + `${esc(lane.writeLabel)}</text>`,
        );
        t.columns.forEach((c, i) => {
            const cy = rowMid(y, i);
            renderCell(lane, c.name, 'read', readX, cy, parts);
            renderCell(lane, c.name, 'write', writeX, cy, parts);
        });
    });
}

function renderFencePanel(
    fence: Fence, x: number, y: number, w: number,
    parts: string[],
): void {
    const h = fencePanelHeight(fence);
    const markX = x + TEXT_INSET_X + LANE_CELL_W / 2;
    const textX = x + TEXT_INSET_X + FENCE_LABEL_W + NAME_PAD;
    const rowY = (i: number): number =>
        y + HEADER_H + i * FENCE_ROW_H + FENCE_ROW_H / 2;
    parts.push(
        `  <g class="fence">`,
        `    <rect class="sbox" x="${x}" y="${y}" `
        + `width="${w}" height="${h}" rx="6" />`,
        `    <rect class="shead" x="${x}" y="${y}" `
        + `width="${w}" height="${HEADER_H}" rx="6" />`,
        `    <text class="sthead" x="${x + TEXT_INSET_X}" `
        + `y="${y + HEADER_BASELINE_Y}">fence</text>`,
    );
    const legend = legendOf(fence);
    legend.forEach((e, i) => {
        parts.push(
            `    <g class="legend" data-legend="${e.key}">`,
            ...markGlyph(
                e.granted, e.keyhole, markX, rowY(i), '      ',
            ),
            `      <text class="fence-text" x="${textX}" `
            + `y="${rowY(i)}">${esc(e.text)}</text>`,
            '    </g>',
        );
    });
    fence.lines.forEach((line, li) => {
        const cy = rowY(legend.length + li);
        parts.push(
            `    <g class="fence-line" data-role="${esc(line.role)}">`,
            `      <text class="fence-role" `
            + `x="${x + TEXT_INSET_X}" y="${cy}">`
            + `${esc(line.role)}</text>`,
            `      <text class="fence-text" x="${textX}" `
            + `y="${cy}">${esc(line.text)}</text>`,
            '    </g>',
        );
    });
    parts.push(`  </g>`);
}

function renderSidecar(
    p: Placed, parts: string[],
): void {
    const {
        table: t, sidecarX: x, sidecarY: y,
        sidecarW: w, sidecarH: h,
    } = p;
    parts.push(
        `  <g class="sidecar">`,
        `    <rect class="sbox" x="${x}" y="${y}" `
        + `width="${w}" height="${h}" rx="6" />`,
        `    <rect class="shead" x="${x}" y="${y}" `
        + `width="${w}" height="${HEADER_H}" rx="6" />`,
        `    <text class="sthead" x="${x + TEXT_INSET_X}" `
        + `y="${y + HEADER_BASELINE_Y}">indexes</text>`,
    );
    t.indexes.forEach((idx, i) => {
        const cy = y + HEADER_H + i * SIDECAR_ROW_H
            + SIDECAR_ROW_H / 2;
        const dx = x + TEXT_INSET_X + RAIL_W / 2;
        const nx = x + TEXT_INSET_X + RAIL_W + NAME_PAD;
        const kx = x + w - TEXT_INSET_X;
        const wt = idx.name === 'pk'
            ? ' diamond-pk' : '';
        parts.push(
            `    <text class="diamond${wt}" x="${dx}" `
            + `y="${cy}" fill="${indexFill(idx.name)}">`
            + `◆</text>`,
            `    <text class="sname" x="${nx}" y="${cy}">`
            + `${esc(indexLeft(idx))}</text>`,
            `    <text class="skeys" x="${kx}" y="${cy}">`
            + `${esc(idx.keysDisplay)}</text>`,
        );
    });
    parts.push(`  </g>`);
}

function renderConnector(
    p: Placed, parts: string[],
): void {
    const y1 = p.y + p.h / 2;
    parts.push(
        `  <path class="slink" d="M ${p.x + p.w} ${y1} `
        + `H ${p.sidecarX}" />`,
    );
}

function renderFkEdge(
    from: Placed,
    to: Placed,
    fromCol: string,
    toCol: string,
    parts: string[],
): void {
    const y1 = rowMid(
        from.y, columnIndex(from.table, fromCol),
    );
    const y2 = rowMid(
        to.y, columnIndex(to.table, toCol),
    );
    parts.push(
        `  <path class="edge" marker-end="url(#fk-arrow)" `
        + `d="M ${from.x} ${y1} H ${LEFT_RAIL_X} `
        + `V ${y2} H ${to.x}" />`,
    );
}

const STYLE = [
    '    <style>',
    '      text { font-family: ui-sans-serif, system-ui,',
    "        'Segoe UI', Helvetica, Arial, sans-serif; }",
    '      .box { fill: hsl(0 0% 100%);',
    '        stroke: hsl(217 30% 88%); stroke-width: 1; }',
    '      .head { fill: hsl(217 36% 46%); }',
    '      .thead { fill: hsl(0 0% 100%); font-size: 12px;',
    '        font-weight: 700; }',
    '      .col, .pk, .fk, .type { font-size: 11px;',
    '        dominant-baseline: middle; }',
    '      .col { fill: hsl(217 45% 15%); }',
    '      .pk { fill: hsl(217 45% 15%); font-weight: 700; }',
    '      .fk { fill: hsl(217 38% 38%);',
    '        font-style: italic; }',
    '      .type { fill: hsl(217 12% 55%);',
    '        text-anchor: end; }',
    '      .edge { fill: none; stroke: hsl(217 34% 60%);',
    '        stroke-width: 1.5; }',
    '      .secondary-index { font-size: 24px; font-weight: 700;',
    '        fill: hsl(217 36% 46%);',
    '        dominant-baseline: middle; }',
    '      .diamond, .sname, .skeys {',
    '        dominant-baseline: middle; }',
    '      .diamond { font-size: 11px; text-anchor: middle; }',
    '      .diamond-pk { font-weight: 700; }',
    '      .sbox { fill: hsl(0 0% 100%);',
    '        stroke: hsl(217 30% 88%); stroke-width: 1; }',
    '      .shead { fill: hsl(217 28% 62%); }',
    '      .sthead { fill: hsl(0 0% 100%); font-size: 12px;',
    '        font-weight: 700; }',
    '      .sname { fill: hsl(217 45% 15%); font-size: 11px; }',
    '      .skeys { fill: hsl(217 12% 55%); font-size: 11px;',
    '        text-anchor: end; }',
    '      .slink { fill: none; stroke: hsl(217 34% 60%);',
    '        stroke-width: 1.5; }',
    '      .lane-rule { fill: none; stroke: hsl(217 30% 88%);',
    '        stroke-width: 1; }',
    '      .lane-role { fill: hsl(217 45% 15%); font-size: 11px;',
    '        font-weight: 700; text-anchor: middle; }',
    '      .lane-right { fill: hsl(217 12% 55%); font-size: 9px;',
    '        text-anchor: middle; }',
    '      .grant { fill: hsl(217 36% 46%); }',
    '      .redaction { fill: hsl(217 45% 12%); }',
    '      .keyhole { fill: hsl(0 0% 100%); }',
    '      .fence-role, .fence-text { font-size: 11px;',
    '        fill: hsl(217 45% 15%);',
    '        dominant-baseline: middle; }',
    '      .fence-role { font-weight: 700; }',
    '    </style>',
];

export type SchemaSvgSources = {
    typesSrc: string;
    dbSrc: string;
    schemaSrc: string;
};

function buildModel(
    typesSrc: string,
    dbSrc: string,
    schemaSrc: string,
): { tables: Table[]; fkEdges: FkEdge[]; fence: Fence } {
    const tableNames = parseTableNames(dbSrc);
    const tableSet = new Set(tableNames);
    const stores = parseStores(dbSrc);

    const parsed = new Set(stores.map((s) => s.table));
    for (const t of tableNames) {
        if (!parsed.has(t)) {
            throw new Error(
                'no store parsed for table: ' + t,
            );
        }
    }
    if (parsed.size !== tableNames.length) {
        throw new Error('store/table count mismatch');
    }

    const secondaryIndexes = parseTableIndexes(dbSrc);
    const tableBodies = parseCreateTableBodies(
        schemaSrc,
    );
    const physical = parseCreateIndexes(schemaSrc);
    for (const idx of physical) {
        if (!tableSet.has(idx.table)) {
            throw new Error(
                'index on unknown table: '
                + idx.rawName,
            );
        }
        indexFill(idx.name);
    }
    indexFill('pk');

    const fkEdges = parseForeignKeys(tableBodies)
        .filter((e) =>
            tableSet.has(e.fromTable)
            && tableSet.has(e.toTable));

    const tables: Table[] = stores.map((s) => {
        const fields = parseFields(typesSrc, s.entity);
        const colNames = new Set(
            fields.map((f) => f.name),
        );
        const pkCols = parsePrimaryKeyColumns(
            tableBodies.get(s.table) ?? '',
        );
        if (pkCols.length === 0) {
            throw new Error(
                'no PRIMARY KEY for table: ' + s.table,
            );
        }
        const pk: IndexRow = {
            name: 'pk',
            method: 'btree',
            opclass: null,
            keysDisplay: pkCols.join(', '),
            columns: pkCols,
        };
        const indexes: IndexRow[] = [
            pk,
            ...physical
                .filter((idx) => idx.table === s.table)
                .map((idx) => ({
                    name: idx.name,
                    method: idx.method,
                    opclass: idx.opclass,
                    keysDisplay: idx.keysDisplay,
                    columns: idx.keyIdents.filter(
                        (id) => colNames.has(id),
                    ),
                })),
        ];
        return {
            name: s.table,
            entity: s.entity,
            columns: fields.map((f) => ({
                name: f.name,
                type: displayType(f.type),
                fk: fkTarget(
                    f.name, f.type, s.table, tableSet,
                ),
                pk: f.name === 'id',
            })),
            secondaryIndexes: new Set(
                secondaryIndexes.get(s.table) ?? [],
            ),
            indexes,
            fence: null,
        };
    });
    const fenced = tables.find(
        (t) => t.name === FENCED_TABLE,
    );
    if (fenced === undefined) {
        throw new Error('no table: ' + FENCED_TABLE);
    }
    const fence = buildFence(fenced, dbSrc, schemaSrc);
    fenced.fence = fence;
    return { tables, fkEdges, fence };
}

function render(
    typesSrc: string,
    dbSrc: string,
    schemaSrc: string,
): string {
    const { tables, fkEdges, fence } = buildModel(
        typesSrc, dbSrc, schemaSrc,
    );
    const tablesLayout = layout(tables);
    const { placed } = tablesLayout;
    const fenceY = tablesLayout.height - PAD_Y + ROW_GAP;
    const fenceW = Math.max(
        fencePanelWidth(fence),
        tablesLayout.width - PAD_LEFT - PAD_RIGHT,
    );
    const width = PAD_LEFT + fenceW + PAD_RIGHT;
    const height = fenceY + fencePanelHeight(fence) + PAD_Y;
    const parts: string[] = [];
    parts.push(
        `<svg xmlns="http://www.w3.org/2000/svg" `
        + `viewBox="0 0 ${width} ${height}" `
        + `width="${width}" height="${height}">`,
        '  <defs>',
        '    <marker id="fk-arrow" markerWidth="8" '
        + 'markerHeight="8" refX="8" refY="4" '
        + 'orient="auto">',
        '      <path d="M 0 0 L 8 4 L 0 8 z" '
        + 'fill="hsl(217 34% 60%)" />',
        '    </marker>',
        ...STYLE,
        '  </defs>',
        `  <rect x="0" y="0" width="${width}" `
        + `height="${height}" fill="hsl(217 30% 97%)" />`,
    );
    for (const t of tables) {
        const p = placed.get(t.name)!;
        renderConnector(p, parts);
        renderBox(p, parts);
        renderSidecar(p, parts);
    }
    for (const e of fkEdges) {
        const from = placed.get(e.fromTable);
        const to = placed.get(e.toTable);
        if (!from || !to) {
            throw new Error(
                'FK edge missing table: '
                + e.fromTable + ' → ' + e.toTable,
            );
        }
        renderFkEdge(
            from, to, e.fromCol, e.toCol, parts,
        );
    }
    renderFencePanel(fence, PAD_LEFT, fenceY, fenceW, parts);
    parts.push('</svg>', '');
    return parts.join('\n');
}

export function renderSchemaSvg(
    src: SchemaSvgSources,
): string {
    return render(
        src.typesSrc, src.dbSrc, src.schemaSrc,
    );
}
