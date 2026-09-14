'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Utensils } from 'lucide-react';

import { cn } from '@/lib/utils';

import { useVendorContext } from './vendor-provider';

/**
 * The vendor's mark and name.
 *
 * Both fallbacks here were somebody else's: an unresolved vendor rendered a
 * `#ef4444` square — a colour from no design system, and not even the
 * platform's own default orange — under the words **"Mina Kitchen"**. Every
 * store on the platform that failed to resolve advertised one particular
 * restaurant.
 *
 * The mark now paints from `--brand`, which the root layout renders
 * server-side, so it is the right colour in the first frame. The name arrives
 * with it, seeded into the query by the same layout, which is why there is no
 * skeleton on a normal load.
 */

interface VendorLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  showName?: boolean;
}

const sizeMap = {
  sm: { box: 'size-8', px: 32, textSize: 'text-base' },
  md: { box: 'size-10', px: 40, textSize: 'text-lg' },
  lg: { box: 'size-12', px: 48, textSize: 'text-xl' },
};

export function VendorLogo({
  className,
  size = 'md',
  showName = true,
}: Readonly<VendorLogoProps>) {
  const { branding, isLoading } = useVendorContext();
  const { box, px, textSize } = sizeMap[size];

  // Only reachable when the server seeded nothing — a host with no vendor, or
  // a client-only render in a test.
  if (isLoading && !branding) {
    return (
      <div className={cn('flex items-center gap-2.5', className)}>
        <div className={cn('bg-muted animate-pulse rounded-xl', box)} />
        {showName && (
          <div className="bg-muted h-5 w-28 animate-pulse rounded" />
        )}
      </div>
    );
  }

  return (
    <Link href="/" className={cn('flex items-center gap-2.5', className)}>
      {branding?.logo ? (
        <Image
          src={branding.logo}
          alt={branding.name ? `${branding.name} logo` : ''}
          width={px}
          height={px}
          className={cn('shrink-0 rounded-xl object-cover', box)}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            'bg-brand text-brand-ink flex shrink-0 items-center justify-center rounded-xl',
            box
          )}
        >
          <Utensils className="size-1/2" />
        </span>
      )}

      {showName && (
        <span
          className={cn(
            'text-foreground font-semibold tracking-tight',
            textSize
          )}
        >
          {branding?.name ?? 'Order online'}
        </span>
      )}
    </Link>
  );
}
