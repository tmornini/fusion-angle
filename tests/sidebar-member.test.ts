import { assertMatch, assertStrictEquals } from
    '@std/assert';
import {
    sidebarMemberNavigation,
} from '../web-app/app/sidebar-member.ts';

const SESSION_IDENTITY = 'pnXmXrxOWayANgDLdCjuBw';

Deno.test(
    'the identity chip opens its identity on identities',
    () => {
        const [page, params] =
            sidebarMemberNavigation(SESSION_IDENTITY);
        assertStrictEquals(page, 'identities');
        assertStrictEquals(params.id, SESSION_IDENTITY);
        assertStrictEquals(
            Object.hasOwn(params, 'memberId'),
            false,
        );
    },
);

Deno.test(
    'the chip no longer opens member-detail',
    () => {
        const src = Deno.readTextFileSync(
            'web-app/app/sidebar-member.ts',
        );
        assertStrictEquals(
            src.includes('member-detail'),
            false,
        );
        assertMatch(src, /'identities'/);
        assertMatch(src, /sidebarMemberNavigation/);
    },
);
