import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PackageForm } from '@/components/admin/packages/package-form';
import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { adminPage } from '@/lib/admin-page';
import { toPackage } from '@/lib/package-view';

interface EditPackagePageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({
  params,
}: EditPackagePageProps): Promise<Metadata> {
  const { id } = await params;

  return {
    title: `Edit Package ${id} - Admin Dashboard`,
    description: 'Edit meal package details and configuration',
  };
}

export default async function EditPackagePage({
  params,
}: EditPackagePageProps) {
  const { db } = await adminPage('packages:write');
  const { id } = await params;

  // Bound to this restaurant: another one's package is simply not there.
  const row = await db.package.findFirst({
    where: { id },
    include: { includedItems: true },
  });
  if (!row) notFound();

  const packageData = toPackage(row);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/admin/packages">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Packages
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold text-gray-900">
            Edit Package: {packageData.name}
          </h1>
          <p className="mt-2 text-gray-600">
            Update package details, items, and pricing
          </p>
        </div>
      </div>

      {/* Package Form */}
      <div className="rounded-lg border bg-white p-6">
        <PackageForm initialData={packageData} />
      </div>
    </div>
  );
}
