'use client';

import Link from 'next/link';
import { ArrowRight, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useMenuItems } from '@/hooks/queries/use-menu-queries';
import { useCartStore } from '@/stores/cart-store';
import { generateId } from '@/utils';
import type { CartItem, MenuItem } from '@/types';
import { useCurrency } from '@/hooks/use-currency';

/**
 * A few dishes from the menu, on the home page.
 *
 * Two claims came out of this. It was headed **"Popular Dishes — local
 * favourites that our customers can't get enough of"** while querying
 * `{ status: 'ACTIVE', limit: 3 }`, which is the first three rows and has
 * nothing to do with popularity; and it painted a **"Top Rated"** badge on
 * whichever dish happened to be at `index === 0`, on a platform that stores no
 * ratings at all. On a store open a day, both were describing custom that had
 * never happened.
 *
 * What it actually shows is three dishes from the menu, so that is what it now
 * says. The spicy marker stays: that one reads a real tag off the item.
 */
export function PopularDishes() {
  const { format } = useCurrency();
  const { addItem } = useCartStore();
  const { data: dishes = [], isLoading } = useMenuItems({
    status: 'ACTIVE',
    limit: 3,
  });

  const handleAddToCart = (dish: MenuItem) => {
    const cartItem: CartItem = {
      id: generateId(),
      menuItemId: dish.id,
      name: dish.name,
      image: dish.image,
      quantity: 1,
      selectedCustomizations: [],
      unitPrice: dish.basePrice,
      totalPrice: dish.basePrice,
    };

    addItem(cartItem);
  };

  // A store with no menu yet shows no section, rather than an empty shelf.
  if (!isLoading && dishes.length === 0) return null;

  return (
    <section className="px-4 py-14 md:px-10 lg:px-20">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
              Straight from the kitchen
            </span>
            <h2 className="mt-1.5 text-3xl font-bold tracking-tight">
              From the menu
            </h2>
          </div>
          <Link
            href="/menu"
            className="text-brand flex items-center gap-1.5 text-sm font-semibold hover:underline"
          >
            See the full menu
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {isLoading
            ? Array.from({ length: 3 }).map((_, index) => (
                <Card key={index} className="flex flex-col overflow-hidden">
                  <div className="bg-muted aspect-4/3 w-full animate-pulse" />
                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div className="bg-muted h-6 w-3/4 animate-pulse rounded" />
                    <div className="bg-muted h-4 w-full animate-pulse rounded" />
                    <div className="bg-muted mt-auto h-10 w-full animate-pulse rounded" />
                  </div>
                </Card>
              ))
            : dishes.map(dish => (
                <Card
                  key={dish.id}
                  className="group hover:border-brand-border flex flex-col overflow-hidden transition-colors"
                >
                  <div className="relative aspect-4/3 w-full overflow-hidden">
                    <div
                      className="bg-muted size-full bg-cover bg-center bg-no-repeat transition-transform duration-500 group-hover:scale-105"
                      style={{ backgroundImage: `url('${dish.image}')` }}
                    />
                    {dish.tags?.includes('spicy') && (
                      <span className="bg-card text-danger-fg absolute top-3 right-3 rounded-md px-2 py-1 text-xs font-semibold shadow-sm">
                        Spicy
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="leading-tight font-semibold">
                        {dish.name}
                      </h3>
                      <span className="tabular shrink-0 font-semibold">
                        {format(dish.basePrice)}
                      </span>
                    </div>

                    <p className="text-muted-foreground line-clamp-2 text-sm leading-relaxed">
                      {dish.description}
                    </p>

                    <Button
                      variant="outline"
                      onClick={() => handleAddToCart(dish)}
                      className="mt-auto w-full"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Add to order
                    </Button>
                  </div>
                </Card>
              ))}
        </div>
      </div>
    </section>
  );
}
