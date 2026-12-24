import type { Metadata } from 'next';
import Link from 'next/link';

import { BillingPanel } from '@/components/admin/settings/billing-panel';
import { CustomDomain } from '@/components/admin/settings/custom-domain';
import { PlanUsage } from '@/components/admin/settings/plan-usage';
import { VendorSettingsForm } from '@/components/admin/settings/vendor-settings-form';
import { isLaunched } from '@/lib/launch';

export const metadata: Metadata = {
  title: 'Settings',
};

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Settings</h1>
          <p className="mt-1 text-sm text-gray-600">
            Your storefront’s name, look and business details.
          </p>
        </div>
        <Link
          href="/admin/settings/staff"
          className="rounded-md border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50"
        >
          Manage staff
        </Link>
      </div>

      <PlanUsage />

      <BillingPanel />

      {isLaunched('customDomains') && <CustomDomain />}

      <VendorSettingsForm />
    </div>
  );
}
