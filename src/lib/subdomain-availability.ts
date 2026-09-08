import { db } from '@/lib/db';
import { subdomainSchema } from '@/lib/subdomain';

/**
 * Whether a subdomain can be claimed right now.
 *
 * Kept apart from the rules in `subdomain.ts` because this one touches the
 * database, and those are imported by the signup form in the browser.
 *
 * Deliberately not a uniqueness guarantee — two signups a millisecond apart
 * both see "available", and the unique index is what actually decides. This
 * exists so the form can say so before the person fills in the rest; the
 * create path still handles the collision.
 */
export type SubdomainAvailability =
  | { available: true }
  | { available: false; reason: string };

export async function checkSubdomainAvailable(
  candidate: string
): Promise<SubdomainAvailability> {
  const parsed = subdomainSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      available: false,
      reason: parsed.error.issues[0]?.message ?? 'Not a valid address',
    };
  }

  const taken = await db.vendor.findUnique({
    where: { subdomain: parsed.data },
    select: { id: true },
  });

  return taken
    ? { available: false, reason: 'That address is already taken' }
    : { available: true };
}
