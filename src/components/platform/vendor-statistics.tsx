'use client';

import { useVendors } from '@/hooks/use-vendor';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Users, Building2, Package, ShoppingCart } from 'lucide-react';

export function VendorStatistics() {
  const { data: vendors, isLoading } = useVendors();

  if (isLoading) {
    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <div className="h-4 w-24 animate-pulse rounded bg-gray-200" />
            </CardHeader>
            <CardContent>
              <div className="h-8 w-32 animate-pulse rounded bg-gray-200" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const stats = {
    totalVendors: vendors?.length || 0,
    activeVendors: vendors?.filter(t => t.status === 'ACTIVE').length || 0,
    trialVendors: vendors?.filter(t => t.status === 'TRIALING').length || 0,
    suspendedVendors:
      vendors?.filter(t => t.status === 'SUSPENDED').length || 0,
    totalUsers:
      vendors?.reduce((sum, t) => sum + (t._count?.users || 0), 0) || 0,
    totalOrders:
      vendors?.reduce((sum, t) => sum + (t._count?.orders || 0), 0) || 0,
    totalMenuItems:
      vendors?.reduce((sum, t) => sum + (t._count?.menuItems || 0), 0) || 0,
    planDistribution: {
      TRIAL: vendors?.filter(t => t.plan === 'TRIAL').length || 0,
      STARTER: vendors?.filter(t => t.plan === 'STARTER').length || 0,
      PROFESSIONAL: vendors?.filter(t => t.plan === 'PROFESSIONAL').length || 0,
      ENTERPRISE: vendors?.filter(t => t.plan === 'ENTERPRISE').length || 0,
    },
  };

  return (
    <div className="space-y-6">
      {/* Primary Stats */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Vendors</CardTitle>
            <Building2 className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalVendors}</div>
            <p className="text-muted-foreground text-xs">
              {stats.activeVendors} active, {stats.trialVendors} trial
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Users</CardTitle>
            <Users className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalUsers}</div>
            <p className="text-muted-foreground text-xs">Across all vendors</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Orders</CardTitle>
            <ShoppingCart className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalOrders}</div>
            <p className="text-muted-foreground text-xs">Platform-wide</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Menu Items</CardTitle>
            <Package className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalMenuItems}</div>
            <p className="text-muted-foreground text-xs">Total catalog size</p>
          </CardContent>
        </Card>
      </div>

      {/* Plan Distribution */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Plan Distribution</CardTitle>
            <CardDescription>Vendors by subscription plan</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {Object.entries(stats.planDistribution).map(([plan, count]) => {
                const percentage =
                  stats.totalVendors > 0
                    ? Math.round((count / stats.totalVendors) * 100)
                    : 0;

                return (
                  <div key={plan} className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{plan}</span>
                      <span className="text-muted-foreground">
                        {count} ({percentage}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-gray-200">
                      <div
                        className="bg-primary h-2 rounded-full transition-all"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status Overview</CardTitle>
            <CardDescription>Vendor status breakdown</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-green-500" />
                  <span className="text-sm">Active</span>
                </div>
                <span className="text-2xl font-bold">
                  {stats.activeVendors}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-blue-500" />
                  <span className="text-sm">Trial</span>
                </div>
                <span className="text-2xl font-bold">{stats.trialVendors}</span>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-yellow-500" />
                  <span className="text-sm">Suspended</span>
                </div>
                <span className="text-2xl font-bold">
                  {stats.suspendedVendors}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top Vendors */}
      <Card>
        <CardHeader>
          <CardTitle>Top Active Vendors</CardTitle>
          <CardDescription>Sorted by number of orders</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {vendors
              ?.filter(t => t.status === 'ACTIVE' || t.status === 'TRIALING')
              .sort((a, b) => (b._count?.orders || 0) - (a._count?.orders || 0))
              .slice(0, 5)
              .map(vendor => (
                <div
                  key={vendor.id}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="h-10 w-10 rounded-full"
                      style={{ backgroundColor: vendor.primaryColor }}
                    />
                    <div>
                      <p className="font-medium">{vendor.name}</p>
                      <p className="text-muted-foreground text-xs">
                        {vendor.subdomain}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{vendor._count?.orders || 0}</p>
                    <p className="text-muted-foreground text-xs">orders</p>
                  </div>
                </div>
              ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
