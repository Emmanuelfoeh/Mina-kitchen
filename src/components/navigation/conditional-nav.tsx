'use client';

import { usePathname } from 'next/navigation';

import { hasStorefrontChrome } from './chrome';
import { MainNav } from './main-nav';

export function ConditionalNav({
  marketing = false,
}: { marketing?: boolean } = {}) {
  const pathname = usePathname();

  if (!hasStorefrontChrome(pathname, { marketing })) {
    return null;
  }

  return <MainNav />;
}
