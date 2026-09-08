'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Vendor, VendorStatus } from '@/types';
import { toast } from 'sonner';

interface ToggleStatusDialogProps {
  vendor: Vendor | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function ToggleStatusDialog({
  vendor,
  open,
  onOpenChange,
  onSuccess,
}: ToggleStatusDialogProps) {
  const [isLoading, setIsLoading] = useState(false);

  if (!vendor) return null;

  // Three statuses now mean 'serving', not two.
  const isActive =
    vendor.status === 'ACTIVE' ||
    vendor.status === 'TRIALING' ||
    vendor.status === 'PAST_DUE';
  const newStatus: VendorStatus = isActive ? 'SUSPENDED' : 'ACTIVE';
  const action = isActive ? 'suspend' : 'activate';

  const handleToggle = async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/admin/vendors/${vendor.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || `Failed to ${action} vendor`);
      }

      toast.success(`Vendor ${action}d successfully`);
      onSuccess();
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `Failed to ${action} vendor`
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isActive ? 'Suspend' : 'Activate'} Vendor
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isActive ? (
              <>
                Are you sure you want to suspend <strong>{vendor.name}</strong>?
                Their users will not be able to access the platform until
                reactivated.
              </>
            ) : (
              <>
                Are you sure you want to activate <strong>{vendor.name}</strong>
                ? Their users will regain access to the platform.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={handleToggle} disabled={isLoading}>
            {isLoading
              ? `${action.charAt(0).toUpperCase() + action.slice(1)}ing...`
              : isActive
                ? 'Suspend'
                : 'Activate'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
