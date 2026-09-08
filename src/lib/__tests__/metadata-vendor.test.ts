/**
 * @jest-environment node
 */
import { generateOrganizationSchema, generateWebsiteSchema } from '../metadata';
import type { Vendor } from '@/types';

function vendor(overrides: Partial<Vendor> = {}): Vendor {
  return {
    id: 't1',
    name: 'Jollof Hub',
    subdomain: 'jollofhub',
    primaryColor: '#FF6B35',
    secondaryColor: '#004E89',
    accentColor: '#F7931E',
    businessEmail: 'hello@jollofhub.example',
    businessPhone: '+1-416-555-0000',
    plan: 'STARTER',
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    settings: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Vendor;
}

const BASE = 'https://jollofhub.minakitchen.ca';

describe('generateOrganizationSchema', () => {
  it('describes the vendor being served, not a hardcoded restaurant', () => {
    const schema = generateOrganizationSchema(vendor(), BASE);

    expect(schema).toMatchObject({
      '@type': 'Restaurant',
      name: 'Jollof Hub',
      url: BASE,
      email: 'hello@jollofhub.example',
      telephone: '+1-416-555-0000',
    });
  });

  it('leaks nothing from the original hardcoded restaurant', () => {
    // Every vendor used to publish Mina's postal address, phone number and
    // "Chef Adebayo" as its founder.
    const serialized = JSON.stringify(
      generateOrganizationSchema(vendor(), BASE)
    );

    // Note: the platform domain legitimately appears inside the baseUrl the
    // caller passes, so it is not in this list — the identity is what matters.
    for (const leak of [
      'Mina Kitchen',
      'Culinary Ave',
      'Adebayo',
      'hello@minakitchen.ca',
      '416-555-0123',
      'facebook.com/minakitchen',
      "Chef's Kitchen",
    ]) {
      expect(serialized).not.toContain(leak);
    }
  });

  it('omits an address the vendor has not configured', () => {
    // No address at all is correct; someone else's address is not.
    const schema = generateOrganizationSchema(vendor(), BASE);
    expect(schema).not.toHaveProperty('address');
    expect(schema).not.toHaveProperty('geo');
    expect(schema).not.toHaveProperty('sameAs');
    expect(schema).not.toHaveProperty('openingHours');
  });

  it('includes a configured address and hours', () => {
    const schema = generateOrganizationSchema(
      vendor({
        settings: {
          address: {
            streetAddress: '9 Market St',
            addressLocality: 'Toronto',
            addressRegion: 'ON',
            postalCode: 'M5V 1A1',
            addressCountry: 'CA',
          },
          openingHours: ['Mo-Sa 11:00-22:00'],
          socialLinks: ['https://instagram.com/jollofhub'],
        },
      }),
      BASE
    );

    expect(schema.address).toMatchObject({
      '@type': 'PostalAddress',
      streetAddress: '9 Market St',
    });
    expect(schema.openingHours).toEqual(['Mo-Sa 11:00-22:00']);
    expect(schema.sameAs).toEqual(['https://instagram.com/jollofhub']);
  });

  it('uses the vendor logo when set and omits it otherwise', () => {
    expect(generateOrganizationSchema(vendor(), BASE)).not.toHaveProperty(
      'logo'
    );
    expect(
      generateOrganizationSchema(
        vendor({ logo: 'https://cdn.example/logo.png' }),
        BASE
      )
    ).toMatchObject({ logo: 'https://cdn.example/logo.png' });
  });
});

describe('generateWebsiteSchema', () => {
  it('names and links the vendor', () => {
    const schema = generateWebsiteSchema(vendor(), BASE);
    expect(schema).toMatchObject({
      '@type': 'WebSite',
      name: 'Jollof Hub',
      url: BASE,
    });
  });

  it('points search at the vendor’s own host', () => {
    const schema = generateWebsiteSchema(vendor(), BASE) as {
      potentialAction: { target: { urlTemplate: string } };
    };
    expect(schema.potentialAction.target.urlTemplate).toBe(
      `${BASE}/menu?search={search_term_string}`
    );
  });
});
