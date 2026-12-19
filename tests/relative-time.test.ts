import { assertEquals } from '@std/assert';
import { relativeTime } from '../web-app/app/relative-time.ts';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

function agoIso(offsetMs: number): string {
    return new Date(Date.now() - offsetMs).toISOString();
}

Deno.test('relativeTime names each band of the past', () => {
    assertEquals(relativeTime(agoIso(30 * 1000)), 'just now');
    assertEquals(relativeTime(agoIso(5 * MINUTE_MS)), '5m ago');
    assertEquals(relativeTime(agoIso(90 * MINUTE_MS)), '1h ago');
    assertEquals(
        relativeTime(agoIso(23 * HOUR_MS + 30 * MINUTE_MS)),
        '23h ago',
    );
});

Deno.test('relativeTime counts whole days past 24 hours', () => {
    assertEquals(
        relativeTime(agoIso(24 * HOUR_MS + 30 * MINUTE_MS)),
        '1d ago',
    );
    assertEquals(
        relativeTime(agoIso(47 * HOUR_MS + 30 * MINUTE_MS)),
        '1d ago',
    );
    assertEquals(
        relativeTime(agoIso(48 * HOUR_MS + 30 * MINUTE_MS)),
        '2d ago',
    );
});
