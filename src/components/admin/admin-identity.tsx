'use client';

import Image from 'next/image';

import { useVendorContext } from '@/components/vendor/vendor-provider';
import { cn } from '@/lib/utils';

/**
 * Whose admin this is.
 *
 * The shell used to say **"Mina's Kitchen"** with the initials **"AE"** in a
 * hardcoded orange square — on every vendor's admin, on a platform whose whole
 * proposition is that each restaurant gets its own. A vendor signing in to run
 * their restaurant was greeted by somebody else's name.
 *
 * The mark paints from `--brand`, which the root layout renders server-side,
 * so it is the right colour in the first frame rather than after
 * `/api/vendor/current` resolves.
 */

/** "Jollof Hub" to "JH"; "Waakye" to "WA". */
export function vendorInitials(name: string | undefined | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

interface AdminIdentityProps {
  /** The host this vendor answers on, shown under the name on wide layouts. */
  showHost?: boolean;
  className?: string;
}

export function AdminIdentity({
  showHost = true,
  className,
}: Readonly<AdminIdentityProps>) {
  const { vendor, branding, isLoading } = useVendorContext();

  const name = branding?.name ?? vendor?.name;
  const host = vendor?.customDomain ?? vendor?.subdomain;

  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      {branding?.logo ? (
        <Image
          src={branding.logo}
          alt=""
          width={32}
          height={32}
          className="size-8 shrink-0 rounded-[9px] object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="bg-brand text-brand-ink flex size-8 shrink-0 items-center justify-center rounded-[9px] text-sm font-bold"
        >
          {isLoading ? '' : vendorInitials(name)}
        </span>
      )}

      <span className="flex min-w-0 flex-col">
        {isLoading && !name ? (
          <span className="bg-muted h-4 w-28 animate-pulse rounded" />
        ) : (
          <span className="truncate text-sm leading-tight font-semibold">
            {name ?? 'Your restaurant'}
          </span>
        )}
        {showHost && host && (
          <span className="text-muted-foreground truncate text-[11.5px] leading-tight">
            {host}
          </span>
        )}
      </span>
    </div>
  );
}
