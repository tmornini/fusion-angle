// Every seeded person's address is one mailbox the product's
// own domain receives, tagged with who the person is, so a
// mail sent to a seeded person reaches no stranger.
export const SEED_MAILBOX = 'seed-data@fusionangle.com';

export function seedAddress(tag: string): string {
    return SEED_MAILBOX.replace('@', `+${tag}@`);
}
