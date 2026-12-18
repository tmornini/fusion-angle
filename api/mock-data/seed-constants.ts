// Fixed seed constants shared by the mock-data composition: the
// reference timestamp and the two demo org ids the per-entity
// seed modules partition members across.

export const MOCK_SEED_TIMESTAMP =
    '2026-01-01T00:00:00.000000Z';

// The seeded pending invitation is sent on the seed's day
// and expires this many days after it, a year, so a seed
// made on any day holds one its invitee can accept. It
// passes its expiry explicitly; the gate does not invent
// one.
export const MOCK_SEED_INVITATION_LIFETIME_DAYS = 365;

// The seed's root org id (Stark Industries). Local to the
// seed — there is no global default org any more.
export const STARK_ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';

// The demo's second organization. org 'BBjWJsjYIDkTRKIIPrzWRw' is a new ROW,
// not
// a new table — generate-schema-svg derives FK targets from
// *_id pluralization, so a new table would shift the schema.
export const ORGANIZATION_TWO = 'BBjWJsjYIDkTRKIIPrzWRw';

// Deterministic org partition for non-admin seeds: even
// index → org 'AjdvjuECVZEgZoFajaIEkg', odd →
// org 'BBjWJsjYIDkTRKIIPrzWRw'.
// ~half/half; the seed test
// pins per-org invariants, not the exact assignments.
export function assignOrganization(index: number): string {
    return index % 2 === 0 ? STARK_ORGANIZATION : ORGANIZATION_TWO;
}
