import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AcceptInvitationForm } from '@/components/auth/accept-invitation-form';

export const metadata: Metadata = {
  title: 'Accept invitation',
  // An invitation link is a credential. Keep it out of search results.
  robots: { index: false, follow: false },
};

export default function AcceptInvitationPage() {
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      {/* useSearchParams needs a Suspense boundary to prerender. */}
      <Suspense
        fallback={<p className="text-center text-sm text-gray-500">Loading…</p>}
      >
        <AcceptInvitationForm />
      </Suspense>
    </main>
  );
}
