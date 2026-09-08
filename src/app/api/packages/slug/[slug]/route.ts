import { withVendor } from '@/lib/request-context';
import { NextResponse } from 'next/server';
import { generateSlug } from '@/lib/utils';

export const GET = withVendor<{ params: Promise<{ slug: string }> }>(
  {},
  async (request, { db }, { params }) => {
    try {
      const { slug } = await params;

      // First, try to find package by slug
      let pkg = await db.package.findFirst({
        where: {
          slug: slug,
          isActive: true,
        },
        include: {
          includedItems: {
            include: {
              menuItem: {
                include: {
                  category: true,
                  customizations: {
                    include: {
                      options: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      // If not found by slug, try to find by generated slug from name
      if (!pkg) {
        const packages = await db.package.findMany({
          where: { isActive: true },
          include: {
            includedItems: {
              include: {
                menuItem: {
                  include: {
                    category: true,
                    customizations: {
                      include: {
                        options: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });

        pkg = packages.find(p => generateSlug(p.name) === slug) || null;
      }

      if (!pkg) {
        return NextResponse.json(
          {
            success: false,
            error: 'Package not found',
          },
          { status: 404 }
        );
      }

      // Transform the data to match frontend expectations
      const transformedPackage = {
        ...pkg,
        type: pkg.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
        slug: pkg.slug || generateSlug(pkg.name),
        features:
          typeof pkg.features === 'string'
            ? JSON.parse(pkg.features)
            : pkg.features,
        includedItems: pkg.includedItems.map(item => ({
          menuItemId: item.menuItemId,
          quantity: item.quantity,
          includedCustomizations:
            typeof item.includedCustomizations === 'string'
              ? JSON.parse(item.includedCustomizations)
              : item.includedCustomizations,
          menuItem: {
            ...item.menuItem,
            basePrice: item.menuItem.basePrice,
            tags: item.menuItem.tags ? JSON.parse(item.menuItem.tags) : [],
            status: item.menuItem.status.toLowerCase(),
            slug: item.menuItem.slug,
            customizations: item.menuItem.customizations.map(customization => ({
              ...customization,
              type: customization.type.toLowerCase() as
                | 'radio'
                | 'checkbox'
                | 'text',
              options: customization.options.map(option => ({
                ...option,
                isAvailable: true,
              })),
            })),
          },
        })),
      };

      return NextResponse.json({
        success: true,
        data: transformedPackage,
      });
    } catch (error) {
      console.error('Error fetching package by slug:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to fetch package',
        },
        { status: 500 }
      );
    }
  }
);
