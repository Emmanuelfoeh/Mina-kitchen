import { z } from 'zod';

/**
 * Subdomain rules, shared by the platform admin's create form and public
 * signup.
 *
 * They used to live inside `/api/admin/vendors`, where only a platform admin
 * could reach them. Signup needs exactly the same rules, and a second copy
 * would be a second thing to keep in step — the kind of drift that eventually
 * lets someone claim `admin.` through the door that forgot to check.
 *
 * Deliberately free of any database import: the signup form imports
 * `suggestSubdomain`, and a `@/lib/db` reference here drags `pg` into the
 * browser bundle and fails the build on `dns`.
 */

/**
 * Subdomains the platform needs for itself, or that would break mail and TLS
 * for the apex domain if a vendor claimed them.
 */
export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'admin',
  'app',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'ns',
  'ns1',
  'ns2',
  'mx',
  'cdn',
  'static',
  'assets',
  'blog',
  'help',
  'support',
  'status',
  'docs',
  'dashboard',
  'billing',
  'account',
  'accounts',
  'auth',
  'login',
  'signup',
  'register',
  'onboarding',
  'test',
  'staging',
  'dev',
  'default',
]);

export const subdomainSchema = z
  .string()
  .min(3, 'Must be at least 3 characters')
  .max(63, 'Too long')
  .regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and hyphens only')
  .refine(value => !value.startsWith('-') && !value.endsWith('-'), {
    message: 'Cannot start or end with a hyphen',
  })
  .refine(value => !RESERVED_SUBDOMAINS.has(value), {
    message: 'That address is reserved',
  });

/**
 * Turn a restaurant name into a plausible subdomain, for prefilling the signup
 * form. Not guaranteed valid or free — the form still checks.
 */
export function suggestSubdomain(name: string): string {
  const slug = name
    .normalize('NFD')
    // Fold accents to their base letter rather than dropping them, so
    // "Àkàrà" suggests "akara" and not "kr".
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63);

  // Trimmed by hand rather than with /^-+|-+$/: an anchored alternation of
  // quantifiers backtracks badly on pathological input, and this is fed
  // whatever someone types.
  let start = 0;
  let end = slug.length;
  while (start < end && slug[start] === '-') start += 1;
  while (end > start && slug[end - 1] === '-') end -= 1;

  return slug.slice(start, end);
}
