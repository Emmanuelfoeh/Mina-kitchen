/**
 * @jest-environment node
 */

import {
  can,
  canAll,
  capabilitiesFor,
  isVendorAdminRole,
  type Capability,
} from '@/lib/permissions';

describe('the capability table', () => {
  it('gives floor staff the day-to-day and nothing structural', () => {
    const allowed: Capability[] = [
      'orders:read',
      'orders:write',
      'menu:read',
      'menu:availability',
      'packages:read',
      'customers:read',
    ];
    const denied: Capability[] = [
      'menu:write',
      'packages:write',
      'staff:manage',
      'settings:write',
      'billing:manage',
      'vendor:delete',
    ];

    expect(canAll('VENDOR_STAFF', allowed)).toBe(true);
    for (const capability of denied) {
      expect(can('VENDOR_STAFF', capability)).toBe(false);
    }
  });

  it('separates changing the menu from marking something sold out', () => {
    // The distinction that makes VENDOR_STAFF worth having: a shift lead can
    // take jollof off the menu tonight, but cannot reprice it.
    expect(can('VENDOR_STAFF', 'menu:availability')).toBe(true);
    expect(can('VENDOR_STAFF', 'menu:write')).toBe(false);
    expect(can('VENDOR_OWNER', 'menu:write')).toBe(true);
  });

  it('gives an owner everything staff have, and more', () => {
    const staff = capabilitiesFor('VENDOR_STAFF');
    expect(canAll('VENDOR_OWNER', staff)).toBe(true);
    expect(capabilitiesFor('VENDOR_OWNER').length).toBeGreaterThan(
      staff.length
    );
  });

  it('gives a diner nothing in the admin', () => {
    expect(capabilitiesFor('CUSTOMER')).toEqual([]);
    expect(can('CUSTOMER', 'orders:read')).toBe(false);
  });

  it('treats a missing role as holding nothing', () => {
    expect(can(null, 'orders:read')).toBe(false);
    expect(can(undefined, 'orders:read')).toBe(false);
    expect(capabilitiesFor(null)).toEqual([]);
  });

  it('admits staff, owners and platform admins to the admin area', () => {
    expect(isVendorAdminRole('VENDOR_STAFF')).toBe(true);
    expect(isVendorAdminRole('VENDOR_OWNER')).toBe(true);
    expect(isVendorAdminRole('PLATFORM_ADMIN')).toBe(true);
    expect(isVendorAdminRole('CUSTOMER')).toBe(false);
    expect(isVendorAdminRole(null)).toBe(false);
  });
});
