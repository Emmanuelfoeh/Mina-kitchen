import { AdminSidebar } from '@/components/admin/admin-sidebar';
import { ImpersonationBanner } from '@/components/admin/impersonation-banner';
import { AdminHeader } from '@/components/admin/admin-header';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <ImpersonationBanner />
      <div className="flex flex-1">
        <AdminSidebar className="hidden md:flex" />
        <div className="flex flex-1 flex-col md:ml-64">
          <AdminHeader />
          <main className="flex-1 p-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
