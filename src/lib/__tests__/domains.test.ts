/**
 * @jest-environment node
 */

import {
  checkDomainOwnership,
  generateDomainToken,
  isReservedDomain,
  normaliseDomain,
  txtRecordName,
  TXT_RECORD_PREFIX,
} from '@/lib/domains';

const ORIGINAL = { ...process.env };
afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('what may be claimed', () => {
  it('accepts an ordinary hostname', () => {
    expect(normaliseDomain('jollofhub.com')).toBe('jollofhub.com');
    expect(normaliseDomain('shop.jollofhub.co.uk')).toBe(
      'shop.jollofhub.co.uk'
    );
  });

  it('tidies what people actually paste', () => {
    expect(normaliseDomain('  HTTPS://JollofHub.com/menu  ')).toBe(
      'jollofhub.com'
    );
    expect(normaliseDomain('jollofhub.com.')).toBe('jollofhub.com');
  });

  it('refuses anything that is not a plain hostname', () => {
    for (const bad of [
      '',
      'localhost',
      'jollofhub',
      '*.jollofhub.com',
      'jollofhub.com:8080',
      '-bad.com',
      'bad-.com',
      'jollofhub.123',
      'a'.repeat(300) + '.com',
    ]) {
      expect(normaliseDomain(bad)).toBeNull();
    }
  });

  it('refuses the platform’s own domains', () => {
    process.env.PLATFORM_ADMIN_HOST = 'admin.minakitchen.ca';
    process.env.NEXT_PUBLIC_SITE_URL = 'https://minakitchen.ca';

    // Claiming these would let a vendor intercept traffic meant for us.
    expect(isReservedDomain('minakitchen.ca')).toBe(true);
    expect(isReservedDomain('admin.minakitchen.ca')).toBe(true);
    expect(isReservedDomain('anything.minakitchen.ca')).toBe(true);

    expect(isReservedDomain('jollofhub.com')).toBe(false);
    // Not a suffix-string match: a different domain that merely ends in the
    // same letters is fair game.
    expect(isReservedDomain('notminakitchen.ca')).toBe(false);
  });
});

describe('the proof', () => {
  it('is a fresh random token each time', () => {
    const a = generateDomainToken();
    const b = generateDomainToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^mk-verify-[0-9a-f]{32}$/);
  });

  it('is looked for under the claimed domain', () => {
    expect(txtRecordName('jollofhub.com')).toBe(
      `${TXT_RECORD_PREFIX}.jollofhub.com`
    );
  });
});

describe('checking DNS', () => {
  const token = 'mk-verify-abc';

  it('confirms when the record matches', async () => {
    const result = await checkDomainOwnership(
      'jollofhub.com',
      token,
      async () => [[token]]
    );
    expect(result.verified).toBe(true);
  });

  it('joins the chunks a long TXT record is split into', async () => {
    // The protocol splits values at 255 characters; a naive `[0]` would miss
    // the match on anything long.
    const result = await checkDomainOwnership(
      'jollofhub.com',
      'abcdef',
      async () => [['abc', 'def']]
    );
    expect(result.verified).toBe(true);
  });

  it('refuses when the value is someone else’s token', async () => {
    const result = await checkDomainOwnership(
      'jollofhub.com',
      token,
      async () => [['mk-verify-someone-else']]
    );
    expect(result.verified).toBe(false);
    if (!result.verified) expect(result.reason).toMatch(/does not match/);
  });

  it('reads a missing record as "not yet", not as an error', async () => {
    const result = await checkDomainOwnership(
      'jollofhub.com',
      token,
      async () => {
        throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' });
      }
    );

    expect(result.verified).toBe(false);
    if (!result.verified) expect(result.reason).toMatch(/take a few minutes/);
  });

  it('reports a resolver failure distinctly', async () => {
    const result = await checkDomainOwnership(
      'jollofhub.com',
      token,
      async () => {
        throw Object.assign(new Error('boom'), { code: 'SERVFAIL' });
      }
    );

    expect(result.verified).toBe(false);
    if (!result.verified) expect(result.reason).toMatch(/SERVFAIL/);
  });

  it('does not verify on an empty answer', async () => {
    const result = await checkDomainOwnership(
      'jollofhub.com',
      token,
      async () => []
    );
    expect(result.verified).toBe(false);
  });
});
