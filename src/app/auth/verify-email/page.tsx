import type { Metadata } from 'next';
import { Suspense } from 'react';

import { VerifyEmailView } from '@/components/auth/verify-email-view';

export const metadata: Metadata = {
  title: 'Confirm your email',
  // A confirmation link is a credential. Keep it out of search results.
  robots: { index: false, follow: false },
};

export default function VerifyEmailPage() {
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      {/* useSearchParams needs a Suspense boundary to prerender. */}
      <Suspense
        fallback={<p className="text-center text-sm text-gray-500">Loading…</p>}
      >
        <VerifyEmailView />
      </Suspense>
    </main>
  );
}
