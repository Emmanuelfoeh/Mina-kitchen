'use client';

import { ReactNode } from 'react';
import { useVendorFeature } from './vendor-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Lock } from 'lucide-react';

interface FeatureGateProps {
  feature: string;
  children: ReactNode;
  fallback?: ReactNode;
  showUpgradeMessage?: boolean;
}

/**
 * Component that conditionally renders content based on vendor's plan
 */
export function FeatureGate({
  feature,
  children,
  fallback,
  showUpgradeMessage = true,
}: FeatureGateProps) {
  const { canUseFeature, plan } = useVendorFeature();

  if (canUseFeature(feature)) {
    return <>{children}</>;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  if (showUpgradeMessage) {
    return (
      <Alert className="my-4">
        <Lock className="h-4 w-4" />
        <AlertTitle>Feature Locked</AlertTitle>
        <AlertDescription>
          This feature is not available on your current plan ({plan}). Contact
          your administrator to upgrade and unlock it.
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}

/**
 * Hook-based feature gate for conditional logic
 */
export function useFeatureGate(feature: string): boolean {
  const { canUseFeature } = useVendorFeature();
  return canUseFeature(feature);
}
