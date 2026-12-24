'use client';

import { useState } from 'react';
import { Vendor } from '@/types';
import { PlatformMetrics } from '@/components/platform/platform-metrics';
import { VendorStatistics } from '@/components/platform/vendor-statistics';
import { VendorList } from '@/components/platform/vendor-list';
import { VendorFormDialog } from '@/components/platform/vendor-form-dialog';
import { DeleteVendorDialog } from '@/components/platform/delete-vendor-dialog';
import { ToggleStatusDialog } from '@/components/platform/toggle-status-dialog';
import { ImpersonateDialog } from '@/components/platform/impersonate-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * No check of its own on who is looking. Middleware lets only an operator's
 * session reach it, every endpoint it calls checks again, and `AuthProvider`
 * leaves the console once the session has ended. A check here ran before the
 * browser had read who was signed in, so opening the console by its address
 * always ended at the login page.
 */
export default function SuperAdminPage() {
  const queryClient = useQueryClient();
  const [selectedVendor, setSelectedVendor] = useState<Vendor | null>(null);
  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [impersonateOpen, setImpersonateOpen] = useState(false);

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

  const handleImpersonate = (vendor: Vendor) => {
    setSelectedVendor(vendor);
    setImpersonateOpen(true);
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
          {/* Platform-wide first — signups, revenue and the to-do list are
              what an operator opens this page for. The per-vendor statistics
              below answer a narrower question. */}
          <PlatformMetrics />
          <VendorStatistics />
        </TabsContent>

        <TabsContent value="vendors" className="space-y-6">
          <VendorList
            onCreateVendor={handleCreateVendor}
            onEditVendor={handleEditVendor}
            onDeleteVendor={handleDeleteVendor}
            onToggleStatus={handleToggleStatus}
            onImpersonate={handleImpersonate}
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

      <ImpersonateDialog
        vendor={selectedVendor}
        open={impersonateOpen}
        onOpenChange={setImpersonateOpen}
      />
    </div>
  );
}
