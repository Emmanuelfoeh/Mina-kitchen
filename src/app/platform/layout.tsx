import Link from 'next/link';

import type { Metadata } from 'next';

import { isLaunched } from '@/lib/launch';

export const metadata: Metadata = {
  title: { default: 'Platform', template: '%s · Platform' },
  // The operator console is not a public page.
  robots: { index: false, follow: false },
};

/**
 * The platform operator's shell.
 *
 * Deliberately its own layout rather than a section inside the vendor admin:
 * the two planes have different audiences and different authorization rules,
 * and sharing chrome is how an operator ends up unsure which one they are
 * looking at. The slate colouring is the visual half of that — nothing here
 * carries a vendor's branding, because nothing here belongs to a vendor.
 */
export default function PlatformLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-3">
          <Link href="/platform" className="font-semibold">
            Platform
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/platform" className="hover:underline">
              Vendors
            </Link>
            {isLaunched('customDomains') && (
              <Link href="/platform/domains" className="hover:underline">
                Domains
              </Link>
            )}
            <Link href="/platform/audit" className="hover:underline">
              Audit log
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
