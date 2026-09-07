import { useQuery } from '@tanstack/react-query';
import { apiGet, ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { Tenant } from '@/types';

/**
 * Hook to get current tenant information from the server.
 * Primarily used for displaying tenant branding in the UI.
 */
export function useTenant() {
  return useQuery<Tenant | null>({
    queryKey: queryKeys.tenant.current(),
    queryFn: async ({ signal }) => {
      try {
        return await apiGet<Tenant>('/api/tenant/current', { signal });
      } catch (error) {
        // No tenant resolved for this host is an expected state, not an error.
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
 * Hook to get tenant branding (colors, logo, etc.)
 */
export function useTenantBranding() {
  const { data: tenant, isLoading } = useTenant();

  return {
    isLoading,
    branding: tenant
      ? {
          name: tenant.name,
          logo: tenant.logo,
          primaryColor: tenant.primaryColor,
          secondaryColor: tenant.secondaryColor,
          accentColor: tenant.accentColor,
          businessEmail: tenant.businessEmail,
          businessPhone: tenant.businessPhone,
        }
      : null,
  };
}

/**
 * Hook for super admins to list all tenants.
 */
export function useTenants() {
  return useQuery<Tenant[]>({
    queryKey: queryKeys.tenant.list(),
    queryFn: async ({ signal }) => {
      const data = await apiGet<{ tenants: Tenant[] }>('/api/admin/tenants', {
        signal,
      });
      return data.tenants;
    },
    staleTime: 2 * 60 * 1000, // Cache for 2 minutes
  });
}
