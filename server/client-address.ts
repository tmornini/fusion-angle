// Who a client is to every count kept by network: the
// sign-in throttle, sign-up's limits, and the /status member
// that shows a caller its own. One reading serves all three,
// so what /status shows is what is counted.
//
// Forwarded and X-Forwarded-For are never read: anyone may
// send either, and Render appends to the second.

import { REQUEST_HEADERS } from '../api/request-header-names.ts';

// Where the address is read: the socket, or the one header
// the platform's edge writes over whatever a client sent.
// The header is true only where every request reaches the
// port through that edge: on any other route the client
// writes it.
export type ClientAddressSource = 'socket' | 'header';

const HEADER_SOURCE = 'header:'
    + REQUEST_HEADERS.cfConnectingIp.name;
export const CLIENT_ADDRESS_MALFORMED =
    'FA_CLIENT_ADDRESS must be socket or ' + HEADER_SOURCE;

export function clientAddressSourceOf(
    raw: string,
): ClientAddressSource {
    if (raw === 'socket') return 'socket';
    if (raw === HEADER_SOURCE) return 'header';
    throw new Error(CLIENT_ADDRESS_MALFORMED);
}

// What a client whose address cannot be read counts as: one
// name for all of them, so no one gains a fresh count by
// hiding.
export const UNNAMED_CLIENT = 'unnamed';

export type ClientNetwork = {
    // An IPv4 address whole, or an IPv6 address's /64: the
    // least one customer holds.
    readonly network: string;
    // An IPv4 address whole, or an IPv6 address's /48: the
    // most one customer is commonly given.
    readonly site: string;
};

const UNNAMED: ClientNetwork = {
    network: UNNAMED_CLIENT, site: UNNAMED_CLIENT,
};

// Four decimal numbers to 255, none with a leading zero.
const IPV4 =
    /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/;
const GROUP = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;

function ipv4Of(text: string): string | undefined {
    return IPV4.test(text) ? text : undefined;
}

// The eight groups of an IPv6 address (RFC 4291 §2.2), each
// with no leading zero, or undefined when the text is none.
// `::` stands for one or more zero groups and may appear
// once; a dotted quad may stand for the last two. A zone, a
// port, and brackets are no part of an address.
function ipv6GroupsOf(text: string): readonly string[] | undefined {
    let spelled = text.toLowerCase();
    const tail = spelled.slice(spelled.lastIndexOf(':') + 1);
    if (tail.includes('.')) {
        if (ipv4Of(tail) === undefined) return undefined;
        const [a, b, c, d] = tail.split('.').map(Number);
        spelled = spelled.slice(0, -tail.length)
            + (a! * 256 + b!).toString(16) + ':'
            + (c! * 256 + d!).toString(16);
    }
    const halves = spelled.split('::');
    if (halves.length > 2) return undefined;
    const sides = halves.map(
        (half) => half === '' ? [] : half.split(':'),
    );
    const head = sides[0]!;
    const rest = sides[1];
    const missing = IPV6_GROUPS
        - head.length - (rest?.length ?? 0);
    if (rest === undefined ? missing !== 0 : missing < 1) {
        return undefined;
    }
    const groups = [
        ...head,
        ...Array.from({ length: missing }, () => '0'),
        ...(rest ?? []),
    ];
    return groups.every((group) => GROUP.test(group))
        ? groups.map((group) => parseInt(group, 16).toString(16))
        : undefined;
}

// ::ffff:a.b.c.d (RFC 4291 §2.5.5.2) names an IPv4 host.
function mappedIpv4Of(
    groups: readonly string[],
): string | undefined {
    const mapped = groups.slice(0, 5).every((g) => g === '0')
        && groups[5] === 'ffff';
    if (!mapped) return undefined;
    return groups.slice(6).flatMap((group) => {
        const pair = parseInt(group, 16);
        return [pair >> 8, pair & 255];
    }).join('.');
}

// `remoteAddress` is the socket's peer, and `header` is the
// declared header's value, or undefined when it is absent.
// Only the one `source` names is read. A header sent twice
// arrives joined by a comma, which no address holds.
export function clientNetworkOf(
    source: ClientAddressSource,
    remoteAddress: string | undefined,
    header: string | undefined,
): ClientNetwork {
    const raw = source === 'socket' ? remoteAddress : header;
    if (raw === undefined) return UNNAMED;
    const text = raw.trim();
    const groups = ipv6GroupsOf(text);
    const ipv4 = ipv4Of(text)
        ?? (groups === undefined ? undefined : mappedIpv4Of(groups));
    if (ipv4 !== undefined) return { network: ipv4, site: ipv4 };
    if (groups === undefined) return UNNAMED;
    return {
        network: groups.slice(0, 4).join(':') + '::/64',
        site: groups.slice(0, 3).join(':') + '::/48',
    };
}
