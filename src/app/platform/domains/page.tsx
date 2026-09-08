import type { Metadata } from 'next';

import { DomainQueue } from '@/components/platform/domain-queue';

export const metadata: Metadata = { title: 'Domains' };

export default function PlatformDomainsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Custom domains</h1>
        <p className="mt-1 text-sm text-slate-600">
          Vendors prove ownership with a TXT record. Activating one is what
          starts routing traffic to their store.
        </p>
      </div>
      <DomainQueue />
    </div>
  );
}
