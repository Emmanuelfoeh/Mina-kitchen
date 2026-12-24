'use client';

import { useState } from 'react';
import {
  Edit,
  CheckCircle,
  Clock,
  Package,
  Truck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useUpdateOrderStatus } from '@/hooks/mutations';
import { useAdminOrder } from '@/hooks/queries/use-admin-queries';
import { ORDER_STATUS_LABELS } from '@/lib/order-status';
import type { OrderStatus } from '@/types';

interface OrderStatusUpdaterProps {
  orderId: string;
}

const statusOptions: Array<{
  value: OrderStatus;
  icon: LucideIcon;
  color: string;
}> = [
  { value: 'PENDING', icon: Clock, color: 'text-yellow-600' },
  { value: 'CONFIRMED', icon: CheckCircle, color: 'text-blue-600' },
  { value: 'PREPARING', icon: Package, color: 'text-orange-600' },
  { value: 'READY', icon: CheckCircle, color: 'text-purple-600' },
  { value: 'OUT_FOR_DELIVERY', icon: Truck, color: 'text-indigo-600' },
  { value: 'DELIVERED', icon: CheckCircle, color: 'text-green-600' },
  { value: 'CANCELLED', icon: XCircle, color: 'text-red-600' },
];

export function OrderStatusUpdater({ orderId }: OrderStatusUpdaterProps) {
  const { data: order } = useAdminOrder(orderId);
  const currentStatus = order?.status;
  const [isOpen, setIsOpen] = useState(false);
  // Null until the operator picks one, so the choice follows the order when
  // someone else moves it.
  const [picked, setPicked] = useState<OrderStatus | null>(null);
  const selectedStatus = picked ?? currentStatus;
  const [notes, setNotes] = useState('');
  const updateStatusMutation = useUpdateOrderStatus();

  function handleStatusUpdate() {
    if (!selectedStatus || selectedStatus === currentStatus) {
      setIsOpen(false);
      return;
    }

    updateStatusMutation.mutate(
      { orderId, status: selectedStatus },
      {
        onSuccess: () => {
          setIsOpen(false);
          setPicked(null);
        },
      }
    );
  }

  const currentStatusOption = statusOptions.find(
    option => option.value === currentStatus
  );
  const CurrentIcon = currentStatusOption?.icon || Clock;

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button
          disabled={!order}
          className="gap-2 bg-[#f97316] text-white hover:bg-[#ea580c]"
        >
          <Edit className="h-4 w-4" />
          Update Status
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Update Order Status</DialogTitle>
          <DialogDescription>
            Change the status of this order and optionally add notes for the
            customer.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Current Status */}
          <div>
            <Label className="text-sm font-medium text-gray-700">
              Current Status
            </Label>
            <div className="mt-1 flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
              <CurrentIcon
                className={`h-4 w-4 ${currentStatusOption?.color}`}
              />
              <span className="font-medium">
                {currentStatus && ORDER_STATUS_LABELS[currentStatus]}
              </span>
            </div>
          </div>

          {/* New Status */}
          <div>
            <Label
              htmlFor="status"
              className="text-sm font-medium text-gray-700"
            >
              New Status
            </Label>
            <Select
              value={selectedStatus}
              onValueChange={value => setPicked(value as OrderStatus)}
            >
              <SelectTrigger id="status" className="mt-1">
                <SelectValue placeholder="Select new status" />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map(option => {
                  const Icon = option.icon;
                  return (
                    <SelectItem key={option.value} value={option.value}>
                      <div className="flex items-center gap-2">
                        <Icon className={`h-4 w-4 ${option.color}`} />
                        <span>{ORDER_STATUS_LABELS[option.value]}</span>
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          {/* Notes */}
          <div>
            <Label
              htmlFor="notes"
              className="text-sm font-medium text-gray-700"
            >
              Notes (Optional)
            </Label>
            <Textarea
              id="notes"
              placeholder="Add any notes or updates for the customer..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="mt-1"
              rows={3}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setIsOpen(false)}
            disabled={updateStatusMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleStatusUpdate}
            disabled={
              updateStatusMutation.isPending || selectedStatus === currentStatus
            }
            className="bg-[#f97316] text-white hover:bg-[#ea580c]"
          >
            {updateStatusMutation.isPending ? 'Updating...' : 'Update Status'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
