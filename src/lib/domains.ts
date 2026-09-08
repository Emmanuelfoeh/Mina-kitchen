import { randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';

/**
 * Proving a vendor owns the domain they claimed.
 *
 * Until now `Vendor.customDomain` was a free-text field, so a vendor could type
 * any hostname they liked — including one they do not own. Today that only
 * breaks their own storefront, because nothing routes to it. On a platform with
 * real traffic it is a hijacking vector: claim a competitor's domain, and every
 * request the CDN forwards for it resolves to your store.
 *
 * The proof is a TXT record. It is the standard mechanism because it requires
 * exactly the access we are trying to establish — control of the domain's DNS —
 * and nothing else.
 */

/** The TXT record's name, under the domain being claimed. */
export const TXT_RECORD_PREFIX = '_minakitchen-verify';

/** How many DNS lookups one claim may trigger before it must be re-created. */
export const MAX_VERIFICATION_ATTEMPTS = 50;

export function generateDomainToken(): string {
  // URL-safe and short enough to paste into a DNS panel without wrapping.
  return `mk-verify-${randomBytes(16).toString('hex')}`;
}

export function txtRecordName(domain: string): string {
  return `${TXT_RECORD_PREFIX}.${domain}`;
}

/**
 * Hostnames a vendor may claim.
 *
 * Rejects anything that is not a plain public hostname: no scheme, no path, no
 * port, no trailing dot, at least one label plus a TLD. Wildcards and
 * single-label names are refused because neither can be verified or routed.
 */
export function normaliseDomain(input: string): string | null {
  const trimmed = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');

  if (!trimmed || trimmed.length > 253) return null;
  if (trimmed.includes(':') || trimmed.includes('*')) return null;

  const labels = trimmed.split('.');
  if (labels.length < 2) return null;

  const label = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
  if (!labels.every(part => label.test(part))) return null;

  // A bare TLD-looking last label with digits is not a real public suffix.
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) return null;

  return trimmed;
}

/**
 * Hostnames nobody may claim.
 *
 * A vendor claiming the platform's own domain — or the platform admin host —
 * would let them intercept traffic meant for us.
 */
export function isReservedDomain(domain: string): boolean {
  const reserved = [
    process.env.PLATFORM_ADMIN_HOST,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_BASE_URL,
  ]
    .filter((value): value is string => !!value)
    .map(value =>
      value
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .toLowerCase()
    );

  if (reserved.includes(domain)) return true;

  // Also refuse anything *under* a reserved apex: `evil.minakitchen.ca` is
  // ours to hand out, not a vendor's to claim as a custom domain.
  return reserved.some(root => domain.endsWith(`.${root}`));
}

export type DomainCheck =
  | { verified: true }
  | { verified: false; reason: string };

/**
 * Look for the TXT record.
 *
 * `dnsLookup` is injectable so tests can exercise every branch — a missing
 * record, a wrong value, a domain that does not resolve — without depending on
 * a real zone or a network.
 */
export async function checkDomainOwnership(
  domain: string,
  expectedToken: string,
  dnsLookup: (name: string) => Promise<string[][]> = name =>
    dns.resolveTxt(name)
): Promise<DomainCheck> {
  let records: string[][];

  try {
    records = await dnsLookup(txtRecordName(domain));
  } catch (error) {
    const code = (error as { code?: string })?.code;

    // ENOTFOUND and ENODATA are the ordinary "you have not added it yet"
    // answers, and should read as such rather than as a failure of ours.
    if (code === 'ENOTFOUND' || code === 'ENODATA') {
      return {
        verified: false,
        reason: `No ${TXT_RECORD_PREFIX} TXT record found yet. DNS changes can take a few minutes to appear.`,
      };
    }

    return {
      verified: false,
      reason: `Could not read DNS for ${domain}${code ? ` (${code})` : ''}.`,
    };
  }

  // A TXT record arrives as an array of string chunks that must be joined —
  // long values are split at 255 characters by the protocol.
  const values = records.map(chunks => chunks.join(''));

  if (values.includes(expectedToken)) return { verified: true };

  return {
    verified: false,
    reason: values.length
      ? 'A TXT record is there, but the value does not match. Check it was copied in full.'
      : `No ${TXT_RECORD_PREFIX} TXT record found yet.`,
  };
}
