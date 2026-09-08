import type { Metadata } from 'next';

import { SetupChecklist } from '@/components/admin/onboarding/setup-checklist';

export const metadata: Metadata = {
  title: 'Set up your store',
};

export default function OnboardingPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">
          Set up your store
        </h1>
        <p className="mt-1 text-sm text-gray-600">
          Four steps to a live storefront. You can leave and come back.
        </p>
      </div>

      <SetupChecklist />
    </div>
  );
}
