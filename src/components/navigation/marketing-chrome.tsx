import Link from 'next/link';

import { Button } from '@/components/ui/button';

/**
 * The chrome for the platform's own host.
 *
 * Deliberately not the storefront's. That nav offers Menu, Packages and a
 * shopping cart, and its footer carries a restaurant's opening hours and
 * address — all of which belong to a vendor, and none of which exist here.
 *
 * Server components: nothing on this host is per-viewer, so there is no reason
 * to ship it to the browser. It also carries no `--brand` tint — the platform
 * is not a vendor, and the neutral ink is the point.
 */

/** The product's own name, distinct from any restaurant on it. */
const PLATFORM_NAME = process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Mina Platform';

export function MarketingNav() {
  return (
    <header className="bg-background/90 sticky top-0 z-50 border-b backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 md:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="bg-foreground text-background flex size-7 items-center justify-center rounded-lg text-xs font-bold"
          >
            {PLATFORM_NAME.charAt(0)}
          </span>
          <span className="font-semibold tracking-tight">{PLATFORM_NAME}</span>
        </Link>

        <nav className="flex items-center gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/contact">Talk to us</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/signup">Start free</Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="bg-muted/40 mt-auto border-t">
      <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between md:px-8">
        <p>
          &copy; {new Date().getFullYear()} {PLATFORM_NAME}. Online ordering for
          restaurants.
        </p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/signup" className="hover:text-foreground">
            Start free
          </Link>
          <Link href="/contact" className="hover:text-foreground">
            Contact
          </Link>
        </nav>
      </div>
    </footer>
  );
}
