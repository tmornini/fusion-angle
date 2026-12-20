import {
    assert,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    Identity,
    type ClientRegistrationEntity,
    type IdentityPiiEntity,
} from '../shared/types.ts';
import { responseMessage } from './fixtures/response-message.ts';
import {
    IDENTITY_WITHOUT_PII_NAME,
    UNNAMED_SERVICE_NAME,
} from '../client/identities.ts';
import {
    IdentityDetailPresenter,
    type IdentityDetailView,
} from '../web-app/app/presenters/identity-detail.ts';
import { html, type SafeHtml } from
    '../web-app/app/safe-html.ts';

// Neither adapters/identities.ts nor
// presenters/identity-detail.ts reads localStorage
// (checked against the full product tree); window/
// document are stubbed because IdentityDetailPresenter
// walks a real DOM tree via renderShell/mutateSlot.
globalThis.window = {
    addEventListener: () => {},
} as unknown as Window & typeof globalThis;
// @ts-expect-error — Node global stub
globalThis.document = { addEventListener: () => {} };

function makeRecordingContainer(): {
    container: HTMLElement;
    allHtml: () => string;
} {
    let shell = '';
    const slots = new Map<string, { html: string }>();
    const makeSlot = (key: string) => {
        let slot = slots.get(key);
        if (!slot) {
            slot = { html: '' };
            slots.set(key, slot);
        }
        const ref = slot;
        return {
            set innerHTML(v: string) {
                ref.html = v;
            },
            get innerHTML(): string {
                return ref.html;
            },
            querySelector(_sel: string) {
                return null;
            },
        };
    };
    const container = {
        set innerHTML(v: string) {
            shell = v;
        },
        get innerHTML(): string {
            return shell;
        },
        querySelector(sel: string) {
            return makeSlot(sel);
        },
    };
    return {
        container: container as unknown as HTMLElement,
        allHtml: () =>
            shell
            + [...slots.values()]
                .map(s => s.html)
                .join(''),
    };
}

// Ada's member PII, as her seat holds it.
const ADA_MEMBER_PII = {
    present: true,
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '555-0100',
    bio: 'First programmer.',
} as const;

// Ada's identity PII, her own account's, each field other
// than her seat's.
const ADA_IDENTITY_PII = {
    name: 'Ada Byron',
    email: 'ada@own.example',
    phone: '555-0199',
    bio: 'Wrote the first program.',
} as const;

// Ada's own detail, as she reads it: her identity PII is
// hers to see.
function personPresenter(
    defaultOrganization?: SafeHtml,
) {
    const view: IdentityDetailView = {
        identity: new Identity({
            id: 'pnXmXrxOWayANgDLdCjuBw', kind: 'person',
        }),
        memberPii: ADA_MEMBER_PII,
        own: {
            mine: true,
            pii: {
                deleted: false,
                ...ADA_IDENTITY_PII,
                message: responseMessage<IdentityPiiEntity>({
                    id: 'pnXmXrxOWayANgDLdCjuBw',
                    ...ADA_IDENTITY_PII,
                }),
            },
        },
        service: { named: false },
        registration: { registered: false as const },
    };
    if (defaultOrganization === undefined) {
        return new IdentityDetailPresenter(view);
    }
    return new IdentityDetailPresenter({
        ...view,
        defaultOrganization,
    });
}

Deno.test(
    'person detail renders the Person badge and'
    + ' personal-info fields',
    () => {
        const rec = makeRecordingContainer();
        personPresenter().renderShell(rec.container);
        const out = rec.allHtml();
        assertNotMatch(
            out, />\s*pnXmXrxOWayANgDLdCjuBw\s*</,
        );
        assertMatch(out, /Person/);
        assertMatch(out, /Personal Information/);
        // The title reads her seat's member PII; the card
        // her own identity PII, and nothing of the seat's.
        assertMatch(out, /<h2[^>]*>\s*Ada Lovelace\s*<\/h2>/);
        assertMatch(out, /Ada Byron/);
        assertMatch(out, /ada@own\.example/);
        assertMatch(out, /555-0199/);
        assertMatch(out, /Wrote the first program\./);
        assertNotMatch(out, /ada@example\.com/);
        assertNotMatch(out, /555-0100/);
        assertNotMatch(out, /First programmer\./);

        // Links to providers and tokens views
        assertMatch(out, /data-identity-link="providers"/);
        assertMatch(out, /data-identity-link="tokens"/);
    },
);

Deno.test(
    'the caller\'s own person offers Remove PII, never erase',
    () => {
        const rec = makeRecordingContainer();
        personPresenter().renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(
            out,
            /data-identity-action="remove">\s*Remove PII\s*</,
        );
        const text = out.replace(/<[^>]*>/g, ' ');
        assertNotMatch(text, /eras/i);
    },
);

Deno.test(
    'deleted person shows IDENTITY_WITHOUT_PII_NAME and the'
    + ' absent marker for the blanked fields',
    () => {
        const rec = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'pnXmXrxOWayANgDLdCjuBw', kind: 'person',
            }),
            memberPii: ADA_MEMBER_PII,
            own: { mine: true, pii: { deleted: true } },
            service: { named: false },
            registration: { registered: false as const },
        }).renderShell(rec.container);
        const out = rec.allHtml();
        // The title reads her member PII; her own erased
        // card names its absence.
        assertMatch(out, /<h2[^>]*>\s*Ada Lovelace\s*<\/h2>/);
        // The call site supplies the named-constant
        // fallback (no bare literal in the presenter).
        assertMatch(out, new RegExp(IDENTITY_WITHOUT_PII_NAME));
        assertMatch(out, /—/);
    },
);

Deno.test(
    'another person\'s detail draws no Personal Information'
    + ' card and no Remove PII',
    () => {
        const person = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'zyGBRshxOnKHUfcyFRqowg', kind: 'person',
            }),
            memberPii: {
                present: true,
                name: 'Jessica Park',
                email: 'jessica@example.com',
                phone: '',
                bio: '',
            },
            own: { mine: false },
            service: { named: false },
            registration: { registered: false as const },
        }).renderShell(person.container);
        const theirs = person.allHtml();
        assertMatch(theirs, /<h2[^>]*>\s*Jessica Park\s*<\/h2>/);
        assertMatch(theirs, /Connections/);
        assertStrictEquals(
            theirs.includes('Personal Information'), false,
        );
        assertStrictEquals(
            theirs.includes('data-identity-action="remove"'), false,
        );
        const service = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'syWUUcdBSbBgMwBiCrgbDw', kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: {
                named: true, name: 'Grok 4.3',
                detail: 'Fast reasoning model',
            },
            registration: { registered: false as const },
        }).renderShell(service.container);
        const its = service.allHtml();
        assertMatch(its, /Grok 4\.3/);
        assertStrictEquals(
            its.includes('id="identity-remove-btn"'), false,
        );
    },
);

Deno.test(
    'named service detail shows its name and Service'
    + ' badge, never the secret',
    () => {
        const rec = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'syWUUcdBSbBgMwBiCrgbDw', kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: {
                named: true, name: 'Grok 4.3',
                detail: 'Fast reasoning model',
            },
            registration: { registered: false as const },
        }).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /Grok 4\.3/);
        assertMatch(out, /Service/);
        assertNotMatch(out, /Credentials/);
        // The secret value never appears.
        assertStrictEquals(out.includes('secret-v'), false);
        // No personal-info card for a service.
        assertStrictEquals(
            out.includes('Personal Information'), false,
        );
        // It is not redacted as an unknown member.
        assertStrictEquals(
            out.includes(IDENTITY_WITHOUT_PII_NAME), false,
        );
    },
);

Deno.test(
    'nameless service detail redacts to the service'
    + ' label, never the id as the title',
    () => {
        const rec = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'BhdhBLQPyktOCbdJzGsggg',
                kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: { named: false },
            registration: { registered: false as const },
        }).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, new RegExp(UNNAMED_SERVICE_NAME));
        assertNotMatch(out, /Credentials/);
        assertNotMatch(
            out, /<h2[^>]*>\s*BhdhBLQPyktOCbdJzGsggg/,
        );
        assertNotMatch(
            out, />\s*BhdhBLQPyktOCbdJzGsggg\s*</,
        );
    },
);

Deno.test(
    'a service identity renders an unregistered'
    + ' registration card',
    () => {
        const { container, allHtml } =
            makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'syWUUcdBSbBgMwBiCrgbDw', kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: { named: true, name: 'Robo',
                detail: 'bot' },
            registration: { registered: false },
        }).renderShell(container);
        assertMatch(allHtml(), /Client registration/);
        assertMatch(allHtml(), /Not registered\./);
        assertMatch(allHtml(), /Register client/);
    },
);

Deno.test(
    'a registered service renders status tone and fields',
    () => {
        const { container, allHtml } =
            makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'syWUUcdBSbBgMwBiCrgbDw', kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: { named: true, name: 'Robo',
                detail: 'bot' },
            registration: {
                registered: true,
                grantTypes: 'client_credentials',
                redirectUris: '',
                jwks: '{"keys":[]}',
                aud: 'fusion-angle',
                status: 'active',
                message: responseMessage<ClientRegistrationEntity>({
                    id: 'syWUUcdBSbBgMwBiCrgbDw',
                    grant_types: 'client_credentials',
                    redirect_uris: '',
                    jwks: '{"keys":[]}',
                    aud: 'fusion-angle',
                    status: 'active',
                }),
            },
        }).renderShell(container);
        assertMatch(allHtml(), /data-tone="success"/);
        assertMatch(allHtml(), /client_credentials/);
        assertMatch(allHtml(), /Manage registration/);
    },
);

Deno.test(
    'the card stack omits an absent default field',
    () => {
        const rec = makeRecordingContainer();
        personPresenter().renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /Personal Information/);
        assertStrictEquals(
            out.includes('default-organization'),
            false,
        );
    },
);

Deno.test(
    'an empty default field is left out of the cards',
    () => {
        const rec = makeRecordingContainer();
        personPresenter(html``)
            .renderShell(rec.container);
        assertStrictEquals(
            rec.allHtml().includes(
                'default-organization',
            ),
            false,
        );
    },
);

Deno.test(
    'the card stack appends the default field',
    () => {
        const rec = makeRecordingContainer();
        personPresenter(html`<select
            id="default-organization"
        ></select>`).renderShell(rec.container);
        const out = rec.allHtml();
        const links = out.indexOf('Connections');
        const field = out.indexOf(
            'default-organization',
        );
        assert(links >= 0);
        assert(field > links);
    },
);

Deno.test(
    'a service card stack keeps the default field',
    () => {
        const rec = makeRecordingContainer();
        new IdentityDetailPresenter({
            identity: new Identity({
                id: 'syWUUcdBSbBgMwBiCrgbDw',
                kind: 'service',
            }),
            memberPii: { present: false },
            own: { mine: false },
            service: { named: false },
            registration: {
                registered: false as const,
            },
            defaultOrganization: html`<select
                id="default-organization"
            ></select>`,
        }).renderShell(rec.container);
        const out = rec.allHtml();
        assertMatch(out, /Client registration/);
        assertMatch(
            out, /id="default-organization"/,
        );
    },
);
