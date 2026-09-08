'use client';

import { useState } from 'react';
import { useVendors } from '@/hooks/use-vendor';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  MoreHorizontal,
  Search,
  Plus,
  Edit,
  Eye,
  Trash2,
  Power,
  PowerOff,
} from 'lucide-react';
import { Vendor, VendorStatus } from '@/types';
import { formatDistanceToNow } from 'date-fns';

interface VendorListProps {
  onCreateVendor: () => void;
  onEditVendor: (vendor: Vendor) => void;
  onDeleteVendor: (vendor: Vendor) => void;
  onToggleStatus: (vendor: Vendor) => void;
  onImpersonate: (vendor: Vendor) => void;
}

const statusColors: Record<VendorStatus, string> = {
  PENDING_VERIFICATION: 'bg-gray-100 text-gray-700',
  TRIALING: 'bg-blue-100 text-blue-800',
  ACTIVE: 'bg-green-100 text-green-800',
  PAST_DUE: 'bg-orange-100 text-orange-800',
  SUSPENDED: 'bg-yellow-100 text-yellow-800',
  CANCELLED: 'bg-red-100 text-red-800',
};

/** The enum names are not what an operator should have to read. */
const statusLabels: Record<VendorStatus, string> = {
  PENDING_VERIFICATION: 'Unverified',
  TRIALING: 'Trial',
  ACTIVE: 'Active',
  PAST_DUE: 'Past due',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
};

export function VendorList({
  onCreateVendor,
  onEditVendor,
  onDeleteVendor,
  onToggleStatus,
  onImpersonate,
}: VendorListProps) {
  const { data: vendors, isLoading } = useVendors();
  const [searchQuery, setSearchQuery] = useState('');

  const filteredVendors = vendors?.filter(
    vendor =>
      vendor.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      vendor.subdomain.toLowerCase().includes(searchQuery.toLowerCase()) ||
      vendor.businessEmail.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="flex items-center justify-center">
            <div className="border-primary h-8 w-8 animate-spin rounded-full border-4 border-t-transparent" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Vendors</CardTitle>
            <CardDescription>
              Manage all vendors in your platform
            </CardDescription>
          </div>
          <Button onClick={onCreateVendor}>
            <Plus className="mr-2 h-4 w-4" />
            Add Vendor
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* Search */}
        <div className="mb-4">
          <div className="relative">
            <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <Input
              placeholder="Search vendors..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Subdomain</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredVendors && filteredVendors.length > 0 ? (
                filteredVendors.map(vendor => (
                  <TableRow key={vendor.id}>
                    <TableCell className="font-medium">
                      <div>
                        <div>{vendor.name}</div>
                        <div className="text-muted-foreground text-xs">
                          {vendor.businessEmail}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <code className="bg-muted rounded px-2 py-1 text-xs">
                        {vendor.subdomain}
                      </code>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{vendor.plan}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={statusColors[vendor.status]}>
                        {statusLabels[vendor.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {formatDistanceToNow(new Date(vendor.createdAt), {
                        addSuffix: true,
                      })}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Actions</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onEditVendor(vendor)}
                          >
                            <Edit className="mr-2 h-4 w-4" />
                            Edit
                          </DropdownMenuItem>
                          {/* Not offered for a cancelled vendor: both of
                              their surfaces are closed, so there is nothing
                              to look at. */}
                          {vendor.status !== 'CANCELLED' && (
                            <DropdownMenuItem
                              onClick={() => onImpersonate(vendor)}
                            >
                              <Eye className="mr-2 h-4 w-4" />
                              View as vendor
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onClick={() => onToggleStatus(vendor)}
                          >
                            {vendor.status === 'ACTIVE' ||
                            vendor.status === 'TRIALING' ||
                            vendor.status === 'PAST_DUE' ? (
                              <>
                                <PowerOff className="mr-2 h-4 w-4" />
                                Suspend
                              </>
                            ) : (
                              <>
                                <Power className="mr-2 h-4 w-4" />
                                Activate
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onDeleteVendor(vendor)}
                            className="text-destructive"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="text-muted-foreground py-8 text-center"
                  >
                    No vendors found
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
