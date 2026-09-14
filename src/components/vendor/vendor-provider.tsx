'use client';

import { createContext, useContext, ReactNode } from 'react';

import { useVendor } from '@/hooks/use-vendor';
import { useVendorPlan } from '@/hooks/queries/use-vendor-plan';
import { planHasFeature } from '@/lib/plans';
import { isPlatformOwnStorefront } from '@/lib/platform-host';
import type { PublicVendor } from '@/types';

interface VendorContextValue {
  /**
   * The public branding record — deliberately **not** a full `Vendor`.
   *
   * It carries no `plan`, no `status` and nothing billing, because the
   * endpoint behind it is public. Code that needs those is on an admin surface
   * and should use `useVendorPlan()`.
   */
  vendor: PublicVendor | null;
  isLoading: boolean;
  branding: {
    name: string;
    logo?: string;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    businessEmail: string;
    businessPhone: string;
  } | null;
  /**
   * Whether this is the platform's own shopfront rather than a customer's.
   * Gates the "run your restaurant here" pitch — see `isPlatformOwnStorefront`.
   */
  isPlatformStore: boolean;
}

const VendorContext = createContext<VendorContextValue>({
  vendor: null,
  isLoading: true,
  branding: null,
  isPlatformStore: false,
});

interface VendorProviderProps {
  children: ReactNode;
  /**
   * The vendor the server already resolved for this host.
   *
   * Seeded so the storefront's name and mark are in the first paint instead of
   * arriving after `/api/vendor/current`. Without it the server-rendered HTML
   * held a loading skeleton where the restaurant's name belongs.
   */
  initialVendor?: PublicVendor | null;
}

export function VendorProvider({
  children,
  initialVendor,
}: Readonly<VendorProviderProps>) {
  const { data: vendor, isLoading } = useVendor(initialVendor);

  // The vendor's colour is NOT injected here. The root layout renders
  // `brandTokens()` onto <html> server-side, so `--brand` is correct in the
  // first byte of HTML rather than assigned after a fetch resolves. Setting it
  // again from an effect would only reintroduce the repaint — and the
  // variables this used to write (`--vendor-primary` and friends) were read by
  // no stylesheet in the app.

  const branding = vendor
    ? {
        name: vendor.name,
        logo: vendor.logo,
        primaryColor: vendor.primaryColor,
        secondaryColor: vendor.secondaryColor,
        accentColor: vendor.accentColor,
        businessEmail: vendor.businessEmail,
        businessPhone: vendor.businessPhone,
      }
    : null;

  return (
    <VendorContext.Provider
      value={{
        vendor: vendor ?? null,
        isLoading,
        branding,
        isPlatformStore: vendor ? isPlatformOwnStorefront(vendor) : false,
      }}
    >
      {children}
    </VendorContext.Provider>
  );
}

export function useVendorContext() {
  const context = useContext(VendorContext);
  if (!context) {
    throw new Error('useVendorContext must be used within VendorProvider');
  }
  return context;
}

/**
 * Whether the signed-in vendor's plan includes a feature.
 *
 * Reads plan and status from `useVendorPlan()`, which asks the capability-gated
 * `/api/admin/vendor`. It used to read them off the public branding record,
 * where neither field is ever sent: `plan` fell through to `'STARTER'` for
 * every vendor on the platform, and `canUseFeature()` — whose first act is to
 * check the status is ACTIVE or TRIALING — compared `undefined` and returned
 * **false for everybody**. Both failures were silent, because the payload was
 * typed as a full `Vendor`.
 *
 * The old explicit "trial has expired" check is gone with it: `trialEndsAt`
 * is not on this payload, and it does not need to be. `pnpm billing:sweep`
 * moves a lapsed trial out of TRIALING, so the status already answers it —
 * and a client clock is the wrong thing to decide a billing question with.
 *
 * Still presentation only. `src/lib/plans.ts` is what the server enforces
 * from, and it re-checks on every write.
 */
export function useVendorFeature() {
  const { data, isLoading } = useVendorPlan();

  const plan = data?.plan ?? 'STARTER';
  const status = data?.status ?? 'PENDING_VERIFICATION';

  const hasFeature = (feature: string): boolean =>
    data ? planHasFeature(plan, feature) : false;

  const canUseFeature = (feature: string): boolean => {
    if (!data) return false;

    if (status !== 'ACTIVE' && status !== 'TRIALING' && status !== 'PAST_DUE') {
      return false;
    }

    return hasFeature(feature);
  };

  return { hasFeature, canUseFeature, plan, status, isLoading };
}
