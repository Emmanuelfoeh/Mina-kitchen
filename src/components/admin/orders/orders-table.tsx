'use client';

import { useState } from 'react';
import {
  MoreHorizontal,
  Download,
  Eye,
  RefreshCw,
  Search,
  CheckCircle,
  Clock,
  Truck,
  Package,
  XCircle,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { useAdminOrders } from '@/hooks/queries/use-admin-queries';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ORDER_STATUSES } from '@/lib/order-filters';
import { useCurrency } from '@/hooks/use-currency';
import {
  useUpdateOrderStatus,
  useBulkUpdateOrderStatus,
} from '@/hooks/mutations';

const statusColors: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  CONFIRMED: 'bg-blue-100 text-blue-700 border-blue-200',
  PREPARING: 'bg-orange-100 text-orange-700 border-orange-200',
  READY: 'bg-purple-100 text-purple-700 border-purple-200',
  OUT_FOR_DELIVERY: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  DELIVERED: 'bg-green-100 text-green-700 border-green-200',
  CANCELLED: 'bg-red-100 text-red-700 border-red-200',
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const statusIcons: Record<string, LucideIcon> = {
  PENDING: Clock,
  CONFIRMED: CheckCircle,
  PREPARING: Package,
  READY: Package,
  OUT_FOR_DELIVERY: Truck,
  DELIVERED: CheckCircle,
  CANCELLED: XCircle,
};

/** The sort options offered, as `field:direction`. */
const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Newest first' },
  { value: 'createdAt:asc', label: 'Oldest first' },
  { value: 'total:desc', label: 'Highest value' },
  { value: 'total:asc', label: 'Lowest value' },
  { value: 'orderNumber:asc', label: 'Order number' },
  { value: 'status:asc', label: 'Status' },
] as const;

export function OrdersTable() {
  const { formatIn } = useCurrency();
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);

  // These controls existed on the page above and were connected to nothing:
  // the search box had no state, the two selects had no handlers, and this
  // component passed `search: ''` and `status: undefined` regardless. The API
  // had implemented all three since it was written.
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<string>(SORT_OPTIONS[0].value);

  // One request when typing stops, not one per keystroke.
  const debouncedSearch = useDebouncedValue(search, 300);
  const [sortBy, sortOrder] = sort.split(':');

  const {
    data,
    isLoading: loading,
    isFetching,
    refetch,
  } = useAdminOrders({
    page: currentPage,
    limit: 20,
    search: debouncedSearch,
    status,
    sortBy,
    sortOrder,
  });

  // Narrowing the set has to return to the first page — page 3 of a filtered
  // list is usually empty, which reads as "no results" rather than "you are
  // past the end". Done in the handlers so nothing sets state from an effect.
  function changeSearch(value: string) {
    setSearch(value);
    setCurrentPage(1);
    setSelectedOrders([]);
  }

  function changeStatus(value: string) {
    setStatus(value);
    setCurrentPage(1);
    setSelectedOrders([]);
  }

  function changeSort(value: string) {
    setSort(value);
    setCurrentPage(1);
  }

  // The export applies the same filters, so what downloads is what is on
  // screen — minus the pagination, which an export should ignore.
  const exportHref = `/api/admin/orders/export?${new URLSearchParams({
    search: debouncedSearch,
    status,
    sortBy,
    sortOrder,
  }).toString()}`;

  const updateStatusMutation = useUpdateOrderStatus();
  const bulkUpdateMutation = useBulkUpdateOrderStatus();

  const orders = data?.orders || [];
  const pagination = data?.pagination || null;

  function updateOrderStatus(orderId: string, newStatus: string) {
    updateStatusMutation.mutate({ orderId, status: newStatus });
  }

  function bulkUpdateStatus(newStatus: string) {
    if (selectedOrders.length === 0) return;

    bulkUpdateMutation.mutate(
      { orderIds: selectedOrders, status: newStatus },
      {
        onSuccess: () => {
          setSelectedOrders([]);
        },
      }
    );
  }

  const formatDate = (dateString: string | Date) => {
    const date =
      typeof dateString === 'string' ? new Date(dateString) : dateString;
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleSelectAll = () => {
    setSelectedOrders(orders.map(order => order.id));
  };

  const handleDeselectAll = () => {
    setSelectedOrders([]);
  };

  const handleSelectOrder = (orderId: string) => {
    setSelectedOrders(prev => [...prev, orderId]);
  };

  const handleDeselectOrder = (orderId: string) => {
    setSelectedOrders(prev => prev.filter(id => id !== orderId));
  };

  const toolbar = (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="relative min-w-0 flex-1">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          value={search}
          onChange={event => changeSearch(event.target.value)}
          placeholder="Order number, customer name or email"
          aria-label="Search orders"
          className="pl-9"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={changeStatus}>
          <SelectTrigger
            className="w-full sm:w-44"
            aria-label="Filter by status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {ORDER_STATUSES.map(value => (
              <SelectItem key={value} value={value}>
                {STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sort} onValueChange={changeSort}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Sort orders">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map(option => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          size="icon"
          onClick={() => refetch()}
          disabled={isFetching}
          aria-label="Refresh orders"
          title="Refresh"
        >
          <RefreshCw
            className={cn('size-4', isFetching && 'animate-spin')}
            aria-hidden="true"
          />
        </Button>

        <Button variant="outline" asChild>
          {/* A plain link: the response is a file, and letting the browser
              handle the download avoids buffering it all in memory first. */}
          <a href={exportHref} download>
            <Download className="size-4" aria-hidden="true" />
            Export
          </a>
        </Button>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-4">
        {toolbar}
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={`skeleton-${i}`}
            className="flex animate-pulse items-center gap-4 p-4"
          >
            <div className="bg-muted h-4 w-4 rounded"></div>
            <div className="bg-muted h-8 w-8 rounded-full"></div>
            <div className="flex-1 space-y-2">
              <div className="bg-muted h-4 w-24 rounded"></div>
              <div className="bg-muted h-3 w-48 rounded"></div>
            </div>
            <div className="bg-muted h-6 w-16 rounded-full"></div>
            <div className="bg-muted h-4 w-16 rounded"></div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {toolbar}

      {orders.length === 0 && (
        <div className="text-muted-foreground rounded-lg border border-dashed px-6 py-14 text-center text-sm">
          {debouncedSearch || status !== 'all'
            ? 'No orders match these filters.'
            : 'No orders yet.'}
        </div>
      )}

      {/* Bulk Actions */}
      {selectedOrders.length > 0 && (
        <div className="flex items-center gap-4 rounded-lg border border-orange-200 bg-orange-50 p-4">
          <span className="text-sm font-medium text-orange-800">
            {selectedOrders.length} order{selectedOrders.length > 1 ? 's' : ''}{' '}
            selected
          </span>
          <div className="flex gap-2">
            <Select onValueChange={bulkUpdateStatus}>
              <SelectTrigger className="w-48 bg-white">
                <SelectValue placeholder="Update status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CONFIRMED">Mark as Confirmed</SelectItem>
                <SelectItem value="PREPARING">Mark as Preparing</SelectItem>
                <SelectItem value="READY">Mark as Ready</SelectItem>
                <SelectItem value="OUT_FOR_DELIVERY">
                  Mark as Out for Delivery
                </SelectItem>
                <SelectItem value="DELIVERED">Mark as Delivered</SelectItem>
                <SelectItem value="CANCELLED">Mark as Cancelled</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedOrders([])}
            >
              Clear Selection
            </Button>
          </div>
        </div>
      )}

      {/* Orders Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-xs font-semibold tracking-wider text-gray-500 uppercase">
            <tr>
              <th className="px-6 py-4">
                <Checkbox
                  checked={
                    selectedOrders.length === orders.length && orders.length > 0
                  }
                  onCheckedChange={checked =>
                    checked ? handleSelectAll() : handleDeselectAll()
                  }
                />
              </th>
              <th className="px-6 py-4">Order</th>
              <th className="px-6 py-4">Customer</th>
              {/* <th className="px-6 py-4">Items</th> */}
              <th className="px-6 py-4">Total</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Type</th>
              <th className="px-6 py-4">Date</th>
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {orders.length > 0 ? (
              orders.map(order => {
                const StatusIcon = statusIcons[order.status];
                return (
                  <tr
                    key={order.id}
                    className="transition-colors hover:bg-gray-50/50"
                  >
                    <td className="px-6 py-4">
                      <Checkbox
                        checked={selectedOrders.includes(order.id)}
                        onCheckedChange={checked =>
                          checked
                            ? handleSelectOrder(order.id)
                            : handleDeselectOrder(order.id)
                        }
                      />
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-gray-900">
                        {order.orderNumber}
                      </div>
                      {order.scheduledFor && (
                        <div className="text-xs text-gray-500">
                          Scheduled: {formatDate(order.scheduledFor)}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-medium text-gray-700">
                        {order.customer?.name || 'Guest'}
                      </div>
                      <div className="text-xs text-gray-500">
                        {order.customer?.email || order.customerId}
                      </div>
                    </td>
                    {/* <td className="max-w-[200px] truncate px-6 py-4 text-sm text-gray-600">
                      {formatOrderItems(order.items)}
                    </td> */}
                    <td className="px-6 py-4 text-sm font-bold text-gray-900">
                      {formatIn(Number(order.total), order.currency)}
                    </td>
                    <td className="px-6 py-4">
                      <Badge
                        variant="outline"
                        className={cn(
                          'gap-1 text-xs font-medium',
                          statusColors[order.status] ||
                            'bg-gray-100 text-gray-700'
                        )}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {order.status.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      <Badge variant="secondary" className="text-xs">
                        {order.deliveryType}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {formatDate(order.createdAt)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link href={`/admin/orders/${order.id}`}>
                              <Eye className="mr-2 h-4 w-4" />
                              View Details
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() =>
                              updateOrderStatus(order.id, 'confirmed')
                            }
                            disabled={order.status === 'confirmed'}
                          >
                            <CheckCircle className="mr-2 h-4 w-4" />
                            Confirm Order
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              updateOrderStatus(order.id, 'preparing')
                            }
                            disabled={order.status === 'preparing'}
                          >
                            <Package className="mr-2 h-4 w-4" />
                            Start Preparing
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => updateOrderStatus(order.id, 'ready')}
                            disabled={order.status === 'ready'}
                          >
                            <CheckCircle className="mr-2 h-4 w-4" />
                            Mark Ready
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              updateOrderStatus(order.id, 'out_for_delivery')
                            }
                            disabled={order.status === 'out_for_delivery'}
                          >
                            <Truck className="mr-2 h-4 w-4" />
                            Out for Delivery
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              updateOrderStatus(order.id, 'delivered')
                            }
                            disabled={order.status === 'delivered'}
                          >
                            <CheckCircle className="mr-2 h-4 w-4" />
                            Mark Delivered
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() =>
                              updateOrderStatus(order.id, 'cancelled')
                            }
                            disabled={order.status === 'cancelled'}
                            className="text-red-600"
                          >
                            <XCircle className="mr-2 h-4 w-4" />
                            Cancel Order
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={9} className="px-6 py-8 text-center text-gray-500">
                  No orders found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <div className="text-sm text-gray-500">
            Showing {(pagination.page - 1) * pagination.limit + 1} to{' '}
            {Math.min(
              pagination.page * pagination.limit,
              pagination.totalCount
            )}{' '}
            of {pagination.totalCount} orders
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={!pagination.hasPrev}
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <span className="text-sm text-gray-600">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(prev => prev + 1)}
              disabled={!pagination.hasNext}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
