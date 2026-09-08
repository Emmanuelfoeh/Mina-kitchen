'use client';

import { useState } from 'react';
import { Vendor } from '@/types';
import { VendorStatistics } from '@/components/admin/super-admin/vendor-statistics';
import { VendorList } from '@/components/admin/super-admin/vendor-list';
import { VendorFormDialog } from '@/components/admin/super-admin/vendor-form-dialog';
import { DeleteVendorDialog } from '@/components/admin/super-admin/delete-vendor-dialog';
import { ToggleStatusDialog } from '@/components/admin/super-admin/toggle-status-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUserStore } from '@/stores/user-store';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function SuperAdminPage() {
  const { user, isAuthenticated } = useUserStore();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selectedVendor, setSelectedVendor] = useState<Vendor | null>(null);
  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);

  // Protection: Only PLATFORM_ADMIN can access
  useEffect(() => {
    if (!isAuthenticated) {
      router.push('/auth/login?callbackUrl=/admin/super-admin');
      return;
    }
    if (user?.role !== 'PLATFORM_ADMIN') {
      router.push('/admin');
      return;
    }
  }, [isAuthenticated, user, router]);

  // Don't render anything if not authorized
  if (!isAuthenticated || user?.role !== 'PLATFORM_ADMIN') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="border-primary h-8 w-8 animate-spin rounded-full border-4 border-t-transparent" />
      </div>
    );
  }

  const handleSuccess = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.vendor.all });
  };

  const handleCreateVendor = () => {
    setSelectedVendor(null);
    setFormDialogOpen(true);
  };

  const handleEditVendor = (vendor: Vendor) => {
    setSelectedVendor(vendor);
    setFormDialogOpen(true);
  };

  const handleDeleteVendor = (vendor: Vendor) => {
    setSelectedVendor(vendor);
    setDeleteDialogOpen(true);
  };

  const handleToggleStatus = (vendor: Vendor) => {
    setSelectedVendor(vendor);
    setStatusDialogOpen(true);
  };

  return (
    <div className="container mx-auto space-y-8 px-4 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          Super Admin Dashboard
        </h1>
        <p className="text-muted-foreground">
          Manage vendors, monitor platform statistics, and oversee operations
        </p>
      </div>

      <Tabs defaultValue="overview" className="space-y-6">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="vendors">Vendors</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <VendorStatistics />
        </TabsContent>

        <TabsContent value="vendors" className="space-y-6">
          <VendorList
            onCreateVendor={handleCreateVendor}
            onEditVendor={handleEditVendor}
            onDeleteVendor={handleDeleteVendor}
            onToggleStatus={handleToggleStatus}
          />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <VendorFormDialog
        vendor={selectedVendor}
        open={formDialogOpen}
        onOpenChange={setFormDialogOpen}
        onSuccess={handleSuccess}
      />

      <DeleteVendorDialog
        vendor={selectedVendor}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onSuccess={handleSuccess}
      />

      <ToggleStatusDialog
        vendor={selectedVendor}
        open={statusDialogOpen}
        onOpenChange={setStatusDialogOpen}
        onSuccess={handleSuccess}
      />
    </div>
  );
}
