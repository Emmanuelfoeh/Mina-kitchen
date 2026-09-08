'use client';

import { createContext, useContext, useEffect, ReactNode } from 'react';
import { useVendor } from '@/hooks/use-vendor';
import { planHasFeature } from '@/lib/plans';
import { isPlatformOwnStorefront } from '@/lib/platform-host';
import type { Vendor } from '@/types';

interface VendorContextValue {
  vendor: Vendor | null;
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

export function VendorProvider({ children }: { children: ReactNode }) {
  const { data: vendor, isLoading } = useVendor();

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

  // Inject CSS variables for vendor colors once branding resolves.
  const primaryColor = branding?.primaryColor;
  const secondaryColor = branding?.secondaryColor;
  const accentColor = branding?.accentColor;
  useEffect(() => {
    if (!primaryColor || !secondaryColor || !accentColor) return;
    const root = document.documentElement;
    root.style.setProperty('--vendor-primary', primaryColor);
    root.style.setProperty('--vendor-secondary', secondaryColor);
    root.style.setProperty('--vendor-accent', accentColor);
  }, [primaryColor, secondaryColor, accentColor]);

  return (
    <VendorContext.Provider
      value={{
        vendor: vendor || null,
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
 * Hook to check if a feature is available for current vendor's plan
 */
export function useVendorFeature() {
  const { vendor } = useVendorContext();

  const hasFeature = (feature: string): boolean => {
    if (!vendor) return false;
    // Reads the same table the server enforces from. This map used to be a
    // literal right here, which meant the client's idea of what a plan
    // included could drift from the server's — and the server had no idea at
    // all, because nothing enforced it.
    return planHasFeature(vendor.plan, feature);
  };

  const canUseFeature = (feature: string): boolean => {
    if (!vendor) return false;

    // Check if vendor is active
    if (
      vendor.status !== 'ACTIVE' &&
      vendor.status !== 'TRIALING' &&
      vendor.status !== 'PAST_DUE'
    ) {
      return false;
    }

    // Check if trial expired
    if (
      vendor.status === 'TRIALING' &&
      vendor.trialEndsAt &&
      new Date(vendor.trialEndsAt) < new Date()
    ) {
      return false;
    }

    return hasFeature(feature);
  };

  return {
    hasFeature,
    canUseFeature,
    plan: vendor?.plan || 'STARTER',
    status: vendor?.status || 'PENDING_VERIFICATION',
  };
}
