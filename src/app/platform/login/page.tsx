import type { Metadata } from 'next';

import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

export default function PlatformLoginPage() {
  return (
    <div className="mx-auto max-w-md py-12">
      <h1 className="mb-1 text-xl font-semibold text-slate-900">
        Platform sign in
      </h1>
      <p className="mb-6 text-sm text-slate-600">
        For platform operators. Vendors sign in on their own store’s address.
      </p>
      <LoginForm console />
    </div>
  );
}
