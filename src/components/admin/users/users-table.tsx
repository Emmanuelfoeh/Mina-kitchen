'use client';

import type { UserRole } from '@prisma/client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MoreHorizontal,
  Eye,
  Edit,
  UserCheck,
  UserX,
  Shield,
  ShieldOff,
  ChevronLeft,
  ChevronRight,
  Download,
  Mail,
  Phone,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import {
  USER_ROLES,
  USER_STATUS_FILTERS,
  type UserStatusFilter,
} from '@/lib/user-filters';
import { cn } from '@/lib/utils';
import Link from 'next/link';

interface UserItem {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  /** The enabled flag. Badly named; see `user-filters.ts`. */
  isVerified: boolean;
  /** When they confirmed their email address, if they have. */
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count: {
    orders: number;
    addresses: number;
  };
}

interface UsersResponse {
  users: UserItem[];
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

/** Human labels for the roles a vendor's user list can contain. */
const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: 'Customer',
  VENDOR_STAFF: 'Staff',
  VENDOR_OWNER: 'Owner',
  PLATFORM_ADMIN: 'Platform admin',
};

const roleColors: Record<string, string> = {
  CUSTOMER: 'bg-blue-100 text-blue-700 border-blue-200',
  VENDOR_STAFF: 'bg-amber-100 text-amber-700 border-amber-200',
  VENDOR_OWNER: 'bg-purple-100 text-purple-700 border-purple-200',
  PLATFORM_ADMIN: 'bg-slate-200 text-slate-800 border-slate-300',
};

const statusColors = {
  enabled: 'bg-success-subtle text-success-fg border-success-border',
  disabled: 'bg-muted text-muted-foreground border-border',
};

/** Sort options, as `field:direction`. */
const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Newest first' },
  { value: 'createdAt:asc', label: 'Oldest first' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'email:asc', label: 'Email A–Z' },
  { value: 'role:asc', label: 'Role' },
] as const;

export function UsersTable() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [pagination, setPagination] = useState<
    UsersResponse['pagination'] | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);

  // These three had no setters at all — `const [roleFilter] = useState('all')`
  // — while the controls that should have driven them sat on the page above,
  // also stateless. The API has supported every one of them since it was
  // written; only the wiring was missing.
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState<string>(SORT_OPTIONS[0].value);

  const debouncedSearch = useDebouncedValue(searchTerm, 300);
  const [sortBy, sortOrder] = sort.split(':');

  const filterParams = useMemo(
    () => ({
      search: debouncedSearch,
      role: roleFilter,
      status: statusFilter,
      sortBy,
      sortOrder,
    }),
    [debouncedSearch, roleFilter, statusFilter, sortBy, sortOrder]
  );

  // What downloads is what is on screen, minus the pagination.
  const exportHref = `/api/admin/users/export?${new URLSearchParams(
    filterParams
  ).toString()}`;

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        ...filterParams,
        page: currentPage.toString(),
        limit: '20',
      });

      const response = await fetch(`/api/admin/users?${params}`);
      if (response.ok) {
        const data = await response.json();
        setUsers(data.data.users);
        setPagination(data.data.pagination);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    } finally {
      setLoading(false);
    }
  }, [currentPage, filterParams]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetch when the page or filters change
    fetchUsers();
  }, [fetchUsers]);

  // Narrowing the set returns to the first page: page 3 of a filtered list is
  // usually empty, which reads as "no results" rather than "past the end".
  // Done in handlers so nothing sets state from an effect.
  function changeSearch(value: string) {
    setSearchTerm(value);
    setCurrentPage(1);
    setSelectedUsers([]);
  }

  function changeRole(value: string) {
    setRoleFilter(value);
    setCurrentPage(1);
    setSelectedUsers([]);
  }

  function changeStatus(value: string) {
    setStatusFilter(value);
    setCurrentPage(1);
    setSelectedUsers([]);
  }

  function changeSort(value: string) {
    setSort(value);
    setCurrentPage(1);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await fetchUsers();
    } finally {
      setRefreshing(false);
    }
  }

  async function updateUserStatus(userId: string, isVerified: boolean) {
    try {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isVerified }),
      });

      if (response.ok) {
        // Refresh users list
        fetchUsers();
      }
    } catch (error) {
      console.error('Failed to update user status:', error);
    }
  }

  async function updateUserRole(userId: string, role: UserRole) {
    try {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ role }),
      });

      if (response.ok) {
        // Refresh users list
        fetchUsers();
      }
    } catch (error) {
      console.error('Failed to update user role:', error);
    }
  }

  async function bulkUpdateStatus(isVerified: boolean) {
    if (selectedUsers.length === 0) return;

    try {
      const response = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userIds: selectedUsers,
          isVerified,
          bulkAction: true,
        }),
      });

      if (response.ok) {
        setSelectedUsers([]);
        fetchUsers();
      }
    } catch (error) {
      console.error('Failed to bulk update users:', error);
    }
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedUsers(users.map(user => user.id));
    } else {
      setSelectedUsers([]);
    }
  };

  const handleSelectUser = (userId: string, checked: boolean) => {
    if (checked) {
      setSelectedUsers(prev => [...prev, userId]);
    } else {
      setSelectedUsers(prev => prev.filter(id => id !== userId));
    }
  };

  // Listen for search input changes
  useEffect(() => {
    const searchInput = document.getElementById(
      'search-users'
    ) as HTMLInputElement;
    if (searchInput) {
      const handleSearch = (e: Event) => {
        const target = e.target as HTMLInputElement;
        setSearchTerm(target.value);
        setCurrentPage(1); // Reset to first page on search
      };

      searchInput.addEventListener('input', handleSearch);
      return () => searchInput.removeEventListener('input', handleSearch);
    }
  }, []);

  const toolbar = (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="relative min-w-0 flex-1">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          value={searchTerm}
          onChange={event => changeSearch(event.target.value)}
          placeholder="Name, email or customer ID"
          aria-label="Search customers"
          className="pl-9"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={roleFilter} onValueChange={changeRole}>
          <SelectTrigger className="w-full sm:w-40" aria-label="Filter by role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any role</SelectItem>
            {USER_ROLES.map(role => (
              <SelectItem key={role} value={role}>
                {ROLE_LABELS[role] ?? role}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={changeStatus}>
          <SelectTrigger
            className="w-full sm:w-48"
            aria-label="Filter by status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(
              Object.entries(USER_STATUS_FILTERS) as Array<
                [UserStatusFilter, string]
              >
            ).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sort} onValueChange={changeSort}>
          <SelectTrigger className="w-full sm:w-40" aria-label="Sort customers">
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
          onClick={refresh}
          disabled={refreshing}
          aria-label="Refresh customers"
          title="Refresh"
        >
          <RefreshCw
            className={cn('size-4', refreshing && 'animate-spin')}
            aria-hidden="true"
          />
        </Button>

        <Button variant="outline" asChild>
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
      <div className="space-y-4 p-6">
        {toolbar}
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="flex animate-pulse items-center gap-4 p-4"
          >
            <div className="h-4 w-4 rounded bg-gray-200"></div>
            <div className="h-10 w-10 rounded-full bg-gray-200"></div>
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
      <div className="px-6 pt-6">{toolbar}</div>

      {users.length === 0 && (
        <div className="text-muted-foreground mx-6 rounded-lg border border-dashed px-6 py-14 text-center text-sm">
          {debouncedSearch || roleFilter !== 'all' || statusFilter !== 'all'
            ? 'No customers match these filters.'
            : 'No customers yet.'}
        </div>
      )}

      {/* Bulk Actions */}
      {selectedUsers.length > 0 && (
        <div className="mx-6 mt-6 flex items-center gap-4 rounded-lg border border-orange-200 bg-orange-50 p-4">
          <span className="text-sm font-medium text-orange-800">
            {selectedUsers.length} user{selectedUsers.length > 1 ? 's' : ''}{' '}
            selected
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => bulkUpdateStatus(true)}
              className="bg-white"
            >
              <UserCheck className="mr-2 h-4 w-4" />
              Activate Selected
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => bulkUpdateStatus(false)}
              className="bg-white"
            >
              <UserX className="mr-2 h-4 w-4" />
              Deactivate Selected
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedUsers([])}
              className="bg-white"
            >
              Clear Selection
            </Button>
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-xs font-semibold tracking-wider text-gray-500 uppercase">
            <tr>
              <th className="px-6 py-4">
                <Checkbox
                  checked={
                    selectedUsers.length === users.length && users.length > 0
                  }
                  onCheckedChange={handleSelectAll}
                />
              </th>
              <th className="px-6 py-4">User</th>
              <th className="px-6 py-4">Contact</th>
              <th className="px-6 py-4">Role</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Orders</th>
              <th className="px-6 py-4">Joined</th>
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users.length > 0 ? (
              users.map(user => {
                return (
                  <tr
                    key={user.id}
                    className="transition-colors hover:bg-gray-50/50"
                  >
                    <td className="px-6 py-4">
                      <Checkbox
                        checked={selectedUsers.includes(user.id)}
                        onCheckedChange={checked =>
                          handleSelectUser(user.id, checked as boolean)
                        }
                      />
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 font-semibold text-orange-600">
                          {user.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium text-gray-900">
                            {user.name}
                          </div>
                          <div className="text-xs text-gray-500">
                            ID: {user.id.slice(-8)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <Mail className="h-3 w-3" />
                          {user.email}
                        </div>
                        {user.phone && (
                          <div className="flex items-center gap-2 text-sm text-gray-600">
                            <Phone className="h-3 w-3" />
                            {user.phone}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-xs font-medium',
                          roleColors[user.role] || 'bg-gray-100 text-gray-700'
                        )}
                      >
                        {user.role === 'VENDOR_OWNER' && (
                          <Shield className="mr-1 h-3 w-3" />
                        )}
                        {user.role}
                      </Badge>
                    </td>
                    <td className="px-6 py-4">
                      {/* `isVerified` is the enabled flag despite its name;
                          whether the person confirmed their address is
                          `emailVerifiedAt`. Rendering one as the other told an
                          owner that a disabled account was merely awaiting
                          confirmation. */}
                      <div className="flex flex-col items-start gap-1">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-xs font-medium',
                            user.isVerified
                              ? statusColors.enabled
                              : statusColors.disabled
                          )}
                        >
                          {user.isVerified ? 'Enabled' : 'Disabled'}
                        </Badge>
                        {!user.emailVerifiedAt && (
                          <span className="text-warning-fg text-[11px] font-medium">
                            Email not confirmed
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      <div className="font-medium">{user._count.orders}</div>
                      <div className="text-xs text-gray-500">
                        {user._count.addresses} address
                        {user._count.addresses !== 1 ? 'es' : ''}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {formatDate(user.createdAt)}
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
                            <Link href={`/admin/customers/${user.id}`}>
                              <Eye className="mr-2 h-4 w-4" />
                              View Profile
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link href={`/admin/customers/${user.id}/edit`}>
                              <Edit className="mr-2 h-4 w-4" />
                              Edit User
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() =>
                              updateUserStatus(user.id, !user.isVerified)
                            }
                          >
                            {user.isVerified ? (
                              <>
                                <UserX className="mr-2 h-4 w-4" />
                                Deactivate User
                              </>
                            ) : (
                              <>
                                <UserCheck className="mr-2 h-4 w-4" />
                                Activate User
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {/* Three roles, so a toggle no longer says what the change is.
                              Each target role is its own item, and the one
                              they already hold is not offered. */}
                          {(
                            [
                              'CUSTOMER',
                              'VENDOR_STAFF',
                              'VENDOR_OWNER',
                            ] as const
                          )
                            .filter(role => role !== user.role)
                            .map(role => (
                              <DropdownMenuItem
                                key={role}
                                onClick={() => updateUserRole(user.id, role)}
                              >
                                {role === 'CUSTOMER' ? (
                                  <ShieldOff className="mr-2 h-4 w-4" />
                                ) : (
                                  <Shield className="mr-2 h-4 w-4" />
                                )}
                                Make {ROLE_LABELS[role].toLowerCase()}
                              </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={8} className="px-6 py-8 text-center text-gray-500">
                  No users found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between px-6 pb-6">
          <div className="text-sm text-gray-500">
            Showing {(pagination.page - 1) * pagination.limit + 1} to{' '}
            {Math.min(
              pagination.page * pagination.limit,
              pagination.totalCount
            )}{' '}
            of {pagination.totalCount} users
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
