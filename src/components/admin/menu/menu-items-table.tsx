'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  MoreHorizontal,
  Edit,
  Trash2,
  Eye,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAdminMenuItems } from '@/hooks/queries/use-admin-queries';
import { useUpdateMenuItemStatus, useDeleteMenuItem } from '@/hooks/mutations';
import type { MenuItem } from '@/types';
import { useCapabilities } from '@/hooks/use-capabilities';
import { useCurrency } from '@/hooks/use-currency';

import { MenuStatusPill } from './menu-status-pill';
import { SoldOutSwitch } from './sold-out-switch';

interface MenuItemsTableProps {
  searchTerm?: string;
  categoryFilter?: string;
  statusFilter?: string;
}

export function MenuItemsTable({
  searchTerm = '',
  categoryFilter = 'all',
  statusFilter = 'all',
}: Readonly<MenuItemsTableProps>) {
  const { format } = useCurrency();
  const [currentPage, setCurrentPage] = useState(1);

  const { data, isLoading: loading } = useAdminMenuItems({
    page: currentPage,
    limit: 10,
    search: searchTerm,
    category: categoryFilter === 'all' ? undefined : categoryFilter,
    status: statusFilter === 'all' ? undefined : statusFilter,
  });

  const canEdit = useCapabilities().can('menu:write');
  const updateStatusMutation = useUpdateMenuItemStatus();
  const deleteMutation = useDeleteMenuItem();

  const items = data?.items || [];
  const pagination = data?.pagination || null;

  const handleStatusChange = (
    itemId: string,
    newStatus: MenuItem['status']
  ) => {
    updateStatusMutation.mutate({ itemId, status: newStatus });
  };

  const handleDelete = (itemId: string) => {
    if (!confirm('Are you sure you want to delete this menu item?')) {
      return;
    }
    deleteMutation.mutate(itemId);
  };

  const parseTags = (tagsString: string): string[] => {
    try {
      return JSON.parse(tagsString || '[]');
    } catch {
      return [];
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={`skeleton-${i}`}
            className="flex animate-pulse items-center gap-4 p-4"
          >
            <div className="h-12 w-12 rounded-lg bg-gray-200"></div>
            <div className="flex-1 space-y-2">
              <div className="h-4 w-32 rounded bg-gray-200"></div>
              <div className="h-3 w-48 rounded bg-gray-200"></div>
            </div>
            <div className="h-6 w-20 rounded-full bg-gray-200"></div>
            <div className="h-4 w-16 rounded bg-gray-200"></div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="hidden w-16 md:table-cell">Image</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="hidden md:table-cell">Category</TableHead>
              <TableHead className="hidden md:table-cell">Price</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Tags</TableHead>
              <TableHead className="w-16">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length > 0 ? (
              items.map((item: MenuItem) => {
                const tags = Array.isArray(item.tags)
                  ? item.tags
                  : parseTags(item.tags);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="hidden md:table-cell">
                      <div className="relative h-12 w-12 overflow-hidden rounded-lg">
                        <Image
                          src={item.image}
                          alt={item.name}
                          fill
                          className="object-cover"
                        />
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>
                        <div className="font-medium">{item.name}</div>
                        <div className="text-sm text-gray-500 md:hidden">
                          {format(Number(item.basePrice))}
                        </div>
                        <div className="hidden max-w-xs truncate text-sm text-gray-500 md:block">
                          {item.description}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <Badge variant="outline">{item.category.name}</Badge>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="font-medium">
                        {format(Number(item.basePrice))}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1 md:flex-row md:items-center md:gap-4">
                        <MenuStatusPill status={item.status} />
                        {/* An inactive dish is off the menu altogether. */}
                        {item.status !== 'INACTIVE' && (
                          <SoldOutSwitch item={item} />
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div className="flex max-w-32 flex-wrap gap-1">
                        {tags.slice(0, 2).map(tag => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className="text-xs"
                          >
                            {tag}
                          </Badge>
                        ))}
                        {tags.length > 2 && (
                          <Badge variant="outline" className="text-xs">
                            +{tags.length - 2}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            className="h-8 w-8 p-0"
                            aria-label={`Actions for ${item.name}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link href={`/admin/menu/${item.id}/view`}>
                              <Eye className="mr-2 h-4 w-4" />
                              View Details
                            </Link>
                          </DropdownMenuItem>
                          {canEdit && (
                            <DropdownMenuItem asChild>
                              <Link href={`/admin/menu/${item.id}/edit`}>
                                <Edit className="mr-2 h-4 w-4" />
                                Edit
                              </Link>
                            </DropdownMenuItem>
                          )}

                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() =>
                              handleStatusChange(
                                item.id,
                                item.status === 'INACTIVE'
                                  ? 'ACTIVE'
                                  : 'INACTIVE'
                              )
                            }
                          >
                            {item.status === 'INACTIVE'
                              ? 'Activate'
                              : 'Deactivate'}
                          </DropdownMenuItem>
                          {canEdit && (
                            <DropdownMenuItem
                              onClick={() => handleDelete(item.id)}
                              className="text-red-600"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="px-6 py-8 text-center text-gray-500"
                >
                  No menu items found
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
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
            of {pagination.totalCount} items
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
