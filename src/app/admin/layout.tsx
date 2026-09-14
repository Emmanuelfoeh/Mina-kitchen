import { AdminHeader } from '@/components/admin/admin-header';
import { AdminMobileNav } from '@/components/admin/admin-mobile-nav';
import { AdminSidebar } from '@/components/admin/admin-sidebar';
import { ImpersonationBanner } from '@/components/admin/impersonation-banner';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="bg-muted/40 flex min-h-screen flex-col">
      <ImpersonationBanner />
      <div className="flex flex-1">
        <AdminSidebar className="hidden md:flex" />
        <div className="flex flex-1 flex-col md:ml-64">
          <AdminHeader />
          {/* The bottom padding clears the mobile bar, which is fixed. Without
              it the last row of every list sits underneath the navigation. */}
          <main className="flex-1 p-4 pb-24 md:p-8 md:pb-8">{children}</main>
        </div>
      </div>
      <AdminMobileNav />
    </div>
  );
}
