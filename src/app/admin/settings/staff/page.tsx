import type { Metadata } from 'next';
import Link from 'next/link';

import { StaffInvitations } from '@/components/admin/settings/staff-invitations';

export const metadata: Metadata = {
  title: 'Staff',
};

export default function StaffSettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link
          href="/admin/settings"
          className="text-sm text-gray-500 hover:underline"
        >
          &larr; Settings
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-gray-900">Staff</h1>
        <p className="mt-1 text-sm text-gray-600">
          Who can get into this admin, and what they can do once they’re here.
        </p>
      </div>

      <StaffInvitations />
    </div>
  );
}
