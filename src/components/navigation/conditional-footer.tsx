'use client';

import { usePathname } from 'next/navigation';

import { hasStorefrontChrome } from './chrome';
import { Footer } from './footer';

export function ConditionalFooter({
  marketing = false,
}: { marketing?: boolean } = {}) {
  const pathname = usePathname();

  if (!hasStorefrontChrome(pathname, { marketing })) {
    return null;
  }

  return <Footer />;
}
