import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Calendar,
  ShoppingBag,
} from 'lucide-react';
import Link from 'next/link';
import { IfCan } from '@/components/admin/if-can';
import { adminPage } from '@/lib/admin-page';
import { findAccount } from '@/lib/restaurant-accounts';
import { ROLE_LABELS } from '@/lib/user-filters';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserProfileDetails } from '@/components/admin/users/user-profile-details';

interface UserDetailsPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function UserDetailsPage({
  params,
}: UserDetailsPageProps) {
  const { db } = await adminPage('customers:read');
  const { id } = await params;
  const user = await findAccount(db, id);

  if (!user) {
    notFound();
  }

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const roleColors: Record<string, string> = {
    CUSTOMER: 'bg-blue-100 text-blue-700 border-blue-200',
    VENDOR_STAFF: 'bg-amber-100 text-amber-700 border-amber-200',
    VENDOR_OWNER: 'bg-purple-100 text-purple-700 border-purple-200',
  };

  const statusColors = {
    enabled: 'bg-success-subtle text-success-fg border-success-border',
    disabled: 'bg-muted text-muted-foreground border-border',
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/admin/customers">
          <Button variant="outline" size="sm" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Users
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">User Profile</h1>
          <p className="text-gray-500">View and manage user account details</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {/* User Info Card */}
        <div className="lg:col-span-1">
          <Card>
            <CardHeader className="text-center">
              <div className="mb-4 flex justify-center">
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-orange-100 text-2xl font-bold text-orange-600">
                  {user.name.charAt(0).toUpperCase()}
                </div>
              </div>
              <CardTitle className="text-xl">{user.name}</CardTitle>
              <div className="mt-2 flex justify-center gap-2">
                <Badge variant="outline" className={roleColors[user.role]}>
                  {ROLE_LABELS[user.role]}
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    user.disabledAt
                      ? statusColors.disabled
                      : statusColors.enabled
                  }
                >
                  {user.disabledAt ? 'Disabled' : 'Enabled'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3 text-sm">
                <Mail className="h-4 w-4 text-gray-400" />
                <span>{user.email}</span>
              </div>
              {user.phone && (
                <div className="flex items-center gap-3 text-sm">
                  <Phone className="h-4 w-4 text-gray-400" />
                  <span>{user.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-3 text-sm">
                <Calendar className="h-4 w-4 text-gray-400" />
                <span>Joined {formatDate(user.createdAt)}</span>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <ShoppingBag className="h-4 w-4 text-gray-400" />
                <span>{user._count.orders} orders placed</span>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <MapPin className="h-4 w-4 text-gray-400" />
                <span>
                  {user._count.addresses} saved address
                  {user._count.addresses !== 1 ? 'es' : ''}
                </span>
              </div>
            </CardContent>
          </Card>

          <IfCan capability="staff:manage">
            <Card className="mt-6">
              <CardHeader>
                <CardTitle className="text-lg">Quick Actions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  asChild
                >
                  <Link href={`/admin/customers/${user.id}/edit`}>
                    Edit, disable or change role
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </IfCan>
        </div>

        {/* Detailed Information */}
        <div className="lg:col-span-2">
          <Suspense
            fallback={
              <div className="space-y-6">
                <div className="animate-pulse">
                  <div className="mb-4 h-6 w-1/4 rounded bg-gray-200"></div>
                  <div className="space-y-3">
                    <div className="h-4 rounded bg-gray-200"></div>
                    <div className="h-4 w-3/4 rounded bg-gray-200"></div>
                  </div>
                </div>
              </div>
            }
          >
            <UserProfileDetails user={user} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
