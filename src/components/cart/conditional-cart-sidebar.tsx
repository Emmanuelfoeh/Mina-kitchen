'use client';

import { usePathname } from 'next/navigation';

import { hasStorefrontChrome } from '@/components/navigation/chrome';

import { CartSidebar } from './cart-sidebar';

export function ConditionalCartSidebar({
  marketing = false,
}: { marketing?: boolean } = {}) {
  const pathname = usePathname();

  if (!hasStorefrontChrome(pathname, { marketing })) {
    return null;
  }

  return <CartSidebar />;
}
