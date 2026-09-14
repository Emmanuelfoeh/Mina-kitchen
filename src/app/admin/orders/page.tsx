import { Suspense } from 'react';

import { OrdersStats } from '@/components/admin/orders/orders-stats';
import { OrdersTable } from '@/components/admin/orders/orders-table';
import { Card, CardContent } from '@/components/ui/card';

/**
 * Order management.
 *
 * This page used to render its own search field, status select, sort select,
 * "Refresh" and "Export Orders" — none of them connected to anything. No
 * state, no handlers, and `OrdersTable` below them passed `search: ''` and
 * `status: undefined` to the query no matter what was on screen. The API had
 * supported all three filters since it was written; only the middle was
 * missing.
 *
 * The controls now live inside `OrdersTable`, which owns the query. That is
 * the point: a filter and the request it narrows should not be able to end up
 * in different components again.
 */
export default function OrderManagementPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
        <p className="text-muted-foreground mt-1">
          Track what is cooking, update statuses and look up a customer&rsquo;s
          order.
        </p>
      </div>

      <Suspense
        fallback={<div className="bg-muted h-24 animate-pulse rounded-xl" />}
      >
        <OrdersStats />
      </Suspense>

      <Card>
        <CardContent className="p-4 md:p-6">
          <Suspense
            fallback={
              <div className="bg-muted h-96 animate-pulse rounded-lg" />
            }
          >
            <OrdersTable />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
