import {
    html, setHtml, SafeHtml,
} from '../safe-html.ts';
import { initials } from '../format.ts';
import { DISPLAY_ABSENT } from '../format.ts';
import { buildPageUrl } from '../navigation.ts';
import { mutedEmptyNote } from './empty-note.ts';
import { ICON_SIZE, iconShield } from '../icons.ts';
import {
    IDENTITY_WITHOUT_PII_NAME,
    UNNAMED_SERVICE_NAME,
    type IdentityRosterRow,
} from '../../../client/index.ts';

const KIND_LABEL: Readonly<
    Record<IdentityRosterRow['kind'], string>
> = {
    person: 'Person',
    service: 'Service',
};

function buildPersonAvatar(name: string): SafeHtml {
    return html`
        <div class="avatar avatar-tinted">
            <span class="${
                'text-sm font-bold text-primary'
            }">${initials(name)}</span>
        </div>`;
}

function buildServiceAvatar(): SafeHtml {
    return html`
        <div class="avatar avatar-tinted">
            ${iconShield(ICON_SIZE.base, 'text-primary')}
        </div>`;
}

function nameOf(row: IdentityRosterRow): string {
    return row.kind === 'person'
        ? (row.pii.deleted
            ? IDENTITY_WITHOUT_PII_NAME
            : row.pii.name)
        : (row.service.named
            ? row.service.name
            : UNNAMED_SERVICE_NAME);
}

function subOf(row: IdentityRosterRow): string {
    return row.kind === 'person'
        ? (row.pii.deleted
            ? DISPLAY_ABSENT
            : row.pii.email)
        : (row.service.named
            ? row.service.detail
            : DISPLAY_ABSENT);
}

// The words a search box matches a row by: what its card
// shows.
export function identitySearchFields(
    row: IdentityRosterRow,
): readonly string[] {
    return [nameOf(row), subOf(row), KIND_LABEL[row.kind]];
}

function buildRow(row: IdentityRosterRow): SafeHtml {
    const isPerson = row.kind === 'person';
    const name = nameOf(row);
    const sub = subOf(row);
    return html`
        <div class="${
            'list-detail-row cursor-pointer'
            + ' flex items-center gap-3'
        }"
            data-identity-id="${row.id}">
            ${
                isPerson
                    ? buildPersonAvatar(name)
                    : buildServiceAvatar()
            }
            <div class="flex-fill min-w-0">
                <h3 class="list-detail-row-title truncate">
                    <a href="${
                        buildPageUrl(
                            'identities',
                            { id: row.id },
                        )
                    }">${name}</a>
                </h3>
                <div class="list-detail-row-badges">
                    <span class="${
                        'badge badge-secondary text-xs'
                    }">${KIND_LABEL[row.kind]}</span>
                </div>
                <p class="list-detail-row-meta truncate">${sub}</p>
            </div>
        </div>`;
}

export class IdentityRosterPresenter {
    readonly #rows: readonly IdentityRosterRow[];

    constructor(rows: readonly IdentityRosterRow[]) {
        this.#rows = rows;
    }

    render(container: HTMLElement): void {
        setHtml(container, html`${
            this.#rows.length === 0
                ? mutedEmptyNote('No identities yet.')
                : html`${this.#rows.map(buildRow)}`
        }`);
    }
}
