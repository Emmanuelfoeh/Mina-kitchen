import type { Metadata } from 'next';

import { AuditViewer } from '@/components/platform/audit-viewer';

export const metadata: Metadata = { title: 'Audit log' };

export default function PlatformAuditPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Audit log</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every privileged action, and who really performed it. Append-only —
          nothing here can be edited or removed.
        </p>
      </div>
      <AuditViewer />
    </div>
  );
}
