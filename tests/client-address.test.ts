import { assertEquals, assertThrows } from '@std/assert';
import {
    CLIENT_ADDRESS_MALFORMED,
    clientAddressSourceOf,
    clientNetworkOf,
    UNNAMED_CLIENT,
} from '../server/client-address.ts';

// Longer than any header line a proxy passes on, and an
// address in no spelling.
const GREAT_LENGTH = 100_000;

// What the header names, and the [network, site] it counts
// as.
const COUNTED: readonly (readonly [string, readonly [string, string]])[] =
    [
        [' 203.0.113.7 ', ['203.0.113.7', '203.0.113.7']],
        ['::ffff:203.0.113.7', ['203.0.113.7', '203.0.113.7']],
        ['::FFFF:cb00:7107', ['203.0.113.7', '203.0.113.7']],
        [
            '2001:db8:1:2::9',
            ['2001:db8:1:2::/64', '2001:db8:1::/48'],
        ],
        [
            '2001:0DB8:0001:0002:3:4:5:6',
            ['2001:db8:1:2::/64', '2001:db8:1::/48'],
        ],
        [
            '2001:db8:1:3::9',
            ['2001:db8:1:3::/64', '2001:db8:1::/48'],
        ],
        ['2001:db8::', ['2001:db8:0:0::/64', '2001:db8:0::/48']],
        [
            '64:ff9b::192.0.2.33',
            ['64:ff9b:0:0::/64', '64:ff9b:0::/48'],
        ],
    ];

Deno.test('an address counts by its network and its site', () => {
    for (const [header, counted] of COUNTED) {
        const network = clientNetworkOf('header', undefined, header);
        assertEquals(
            [network.network, network.site], counted, header,
        );
    }
});

// Each a header no address is spelled as: absent, empty, a
// word, short or long, a number past 255 or with a leading
// zero, a port, a list (a header sent twice arrives as one),
// brackets, a zone, two `::`, too few or too many groups, a
// group of five digits or of no hex, and a dotted quad that
// is not last.
const UNREAD: readonly (string | undefined)[] = [
    undefined,
    '',
    '   ',
    'nonsense',
    '203.0.113',
    '203.0.113.256',
    '203.0.113.07',
    '203.0.113.7:80',
    '203.0.113.7, 198.51.100.4',
    '203.0.113.7,203.0.113.7',
    '2001:db8::1, 2001:db8::2',
    '[2001:db8::1]',
    '[2001:db8::1]:443',
    '2001:db8::1%en0',
    '1::2::3',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4::5:6:7:8',
    '12345::',
    'g::',
    ':::',
    '1.2.3.4::',
    '::ffff:203.0.113.256',
    '1'.repeat(GREAT_LENGTH),
    '1:'.repeat(GREAT_LENGTH) + '1',
];

Deno.test('an address that cannot be read is unnamed', () => {
    for (const header of UNREAD) {
        assertEquals(
            clientNetworkOf('header', '198.51.100.4', header),
            { network: UNNAMED_CLIENT, site: UNNAMED_CLIENT },
            String(header).slice(0, 40),
        );
    }
});

// The socket's peer is read whatever the header says, and the
// header is never read in its place.
Deno.test('a socket reads no header', () => {
    assertEquals(
        clientNetworkOf('socket', '198.51.100.4', '203.0.113.7'),
        { network: '198.51.100.4', site: '198.51.100.4' },
    );
    assertEquals(
        clientNetworkOf('socket', '::ffff:198.51.100.4', undefined),
        { network: '198.51.100.4', site: '198.51.100.4' },
    );
    assertEquals(
        clientNetworkOf('socket', undefined, '203.0.113.7'),
        { network: UNNAMED_CLIENT, site: UNNAMED_CLIENT },
    );
});

// The header is read whoever the socket's peer is, and the
// peer is never read in its place.
Deno.test('a header reads no socket', () => {
    assertEquals(
        clientNetworkOf('header', '198.51.100.4', '203.0.113.7'),
        { network: '203.0.113.7', site: '203.0.113.7' },
    );
    assertEquals(
        clientNetworkOf('header', '198.51.100.4', undefined),
        { network: UNNAMED_CLIENT, site: UNNAMED_CLIENT },
    );
});

Deno.test('only socket or the one header is a source', () => {
    assertEquals(clientAddressSourceOf('socket'), 'socket');
    assertEquals(
        clientAddressSourceOf('header:cf-connecting-ip'), 'header',
    );
    for (const raw of [
        '', 'Socket', 'header', 'header:x-forwarded-for',
        'header:CF-Connecting-IP',
    ]) {
        assertThrows(
            () => clientAddressSourceOf(raw),
            Error,
            CLIENT_ADDRESS_MALFORMED,
        );
    }
    assertEquals(
        CLIENT_ADDRESS_MALFORMED,
        'FA_CLIENT_ADDRESS must be socket or header:cf-connecting-ip',
    );
});
