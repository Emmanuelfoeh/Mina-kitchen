import { Suspense } from 'react';
import { Plus } from 'lucide-react';

import { AddUserModal } from '@/components/admin/users/add-user-modal';
import { UsersTable } from '@/components/admin/users/users-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/**
 * Customers and staff.
 *
 * This page rendered its own search field, a role select, a status select and
 * an "Export Users" button — none of them connected to anything. Below them,
 * `UsersTable` held `const [roleFilter] = useState('all')` with no setter, so
 * the filters it sent were frozen. The API had supported search, role, status
 * and sort since it was written.
 *
 * The controls now live inside `UsersTable`, which owns the fetch — the same
 * move as the orders page, for the same reason: a control and the request it
 * narrows should not live in different components.
 */
export default function CustomersPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
          <p className="text-muted-foreground mt-1">
            Everyone with an account on your store, and the staff who run it.
          </p>
        </div>
        <AddUserModal>
          <Button>
            <Plus className="size-4" aria-hidden="true" />
            Add customer
          </Button>
        </AddUserModal>
      </div>

      <Card className="overflow-hidden">
        <Suspense
          fallback={
            <div className="bg-muted m-6 h-96 animate-pulse rounded-lg" />
          }
        >
          <UsersTable />
        </Suspense>
      </Card>
    </div>
  );
}
