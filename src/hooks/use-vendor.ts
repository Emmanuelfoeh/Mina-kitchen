import { useQuery } from '@tanstack/react-query';
import { apiGet, ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { PublicVendor, Vendor } from '@/types';

/**
 * The vendor this host belongs to, for branding.
 *
 * `initialVendor` is seeded by the root layout, which has already resolved the
 * vendor server-side. Without it every page began by rendering a skeleton
 * where the restaurant's name goes and filled it in once this endpoint
 * answered — so the store's own name was absent from the server-rendered HTML
 * that search engines and the first paint both see.
 *
 * `undefined` means the server did not seed one; `null` means it resolved and
 * there is genuinely no vendor for this host, which is a real answer and not a
 * loading state.
 */
export function useVendor(initialVendor?: PublicVendor | null) {
  return useQuery<PublicVendor | null>({
    queryKey: queryKeys.vendor.current(),
    ...(initialVendor !== undefined ? { initialData: initialVendor } : {}),
    queryFn: async ({ signal }) => {
      try {
        return await apiGet<PublicVendor>('/api/vendor/current', { signal });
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
