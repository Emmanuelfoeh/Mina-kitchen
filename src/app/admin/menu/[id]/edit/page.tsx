import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MenuItemForm } from '@/components/admin/menu/menu-item-form';
import { adminPage } from '@/lib/admin-page';
import Link from 'next/link';

interface EditMenuItemPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function EditMenuItemPage({
  params,
}: EditMenuItemPageProps) {
  const { id } = await params;
  const { db } = await adminPage('menu:write');

  // Bound to this restaurant: another one's dish is simply not there.
  const rawMenuItem = await db.menuItem.findFirst({
    where: { id },
    include: {
      category: true,
      customizations: {
        include: {
          options: true,
        },
      },
    },
  });

  if (!rawMenuItem) {
    notFound();
  }

  // Transform the data to match the form interface. Convert Decimal money
  // fields to numbers so they can cross the server->client (form) boundary.
  const menuItem = {
    ...rawMenuItem,
    basePrice: Number(rawMenuItem.basePrice),
    allergens: rawMenuItem.allergens || [],
    preparationTime: rawMenuItem.preparationTime || undefined,
    chefNotes: rawMenuItem.chefNotes || undefined,
    seoTitle: rawMenuItem.seoTitle || undefined,
    seoDescription: rawMenuItem.seoDescription || undefined,
    customizations: rawMenuItem.customizations.map(customization => ({
      ...customization,
      type: customization.type.toLowerCase() as 'radio' | 'checkbox' | 'text',
      maxSelections: customization.maxSelections || undefined,
      options: customization.options.map(option => ({
        ...option,
        priceModifier: Number(option.priceModifier),
      })),
    })),
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/admin/menu">
          <Button variant="outline" size="sm" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Edit Menu Item</h1>
          <p className="text-gray-500">Update {menuItem.name}</p>
        </div>
      </div>

      {/* Form */}
      <Card>
        <CardHeader>
          <CardTitle>Menu Item Details</CardTitle>
        </CardHeader>
        <CardContent>
          <MenuItemForm initialData={menuItem} isEditing={true} />
        </CardContent>
      </Card>
    </div>
  );
}
