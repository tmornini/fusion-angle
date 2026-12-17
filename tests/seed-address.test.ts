import { assertEquals, assertStrictEquals } from '@std/assert';
import { seedAddress } from '../api/mock-data/seed-address.ts';
import {
    buildMembers, buildUnaffiliatedIdentity,
} from '../api/mock-data/members.ts';

Deno.test('a seeded address is ours, tagged with its name', () => {
    assertStrictEquals(
        seedAddress('onboard'), 'seed-data+onboard@fusionangle.com',
    );
});

Deno.test('every seeded person has the address of their name', () => {
    const people = [...buildMembers(), buildUnaffiliatedIdentity()];
    assertEquals(
        people.map((person) => person.email),
        people.map((person) => seedAddress(
            person.name.toLowerCase().replace(' ', '.'),
        )),
    );
    assertStrictEquals(
        new Set(people.map((person) => person.email)).size, 12,
    );
});
