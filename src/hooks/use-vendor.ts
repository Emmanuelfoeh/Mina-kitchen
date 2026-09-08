import { useQuery } from '@tanstack/react-query';
import { apiGet, ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { Vendor } from '@/types';

/**
 * Hook to get current vendor information from the server.
 * Primarily used for displaying vendor branding in the UI.
 */
export function useVendor() {
  return useQuery<Vendor | null>({
    queryKey: queryKeys.vendor.current(),
    queryFn: async ({ signal }) => {
      try {
        return await apiGet<Vendor>('/api/vendor/current', { signal });
      } catch (error) {
        // No vendor resolved for this host is an expected state, not an error.
        if (error instanceof ApiError && error.status === 404) {
          return null;
        }
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    gcTime: 10 * 60 * 1000, // Keep in cache for 10 minutes
  });
}

/**
 * Hook to get vendor branding (colors, logo, etc.)
 */
export function useVendorBranding() {
  const { data: vendor, isLoading } = useVendor();

  return {
    isLoading,
    branding: vendor
      ? {
          name: vendor.name,
          logo: vendor.logo,
          primaryColor: vendor.primaryColor,
          secondaryColor: vendor.secondaryColor,
          accentColor: vendor.accentColor,
          businessEmail: vendor.businessEmail,
          businessPhone: vendor.businessPhone,
        }
      : null,
  };
}

/**
 * Hook for super admins to list all vendors.
 */
export function useVendors() {
  return useQuery<Vendor[]>({
    queryKey: queryKeys.vendor.list(),
    queryFn: async ({ signal }) => {
      const data = await apiGet<{ vendors: Vendor[] }>('/api/admin/vendors', {
        signal,
      });
      return data.vendors;
    },
    staleTime: 2 * 60 * 1000, // Cache for 2 minutes
  });
}
