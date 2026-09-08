import type { Metadata } from 'next';

import { VendorSignupForm } from '@/components/auth/vendor-signup-form';

export const metadata: Metadata = {
  title: 'Start your store',
  description: 'Set up your own ordering storefront in minutes.',
};

export default function SignupPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <VendorSignupForm />
    </main>
  );
}
