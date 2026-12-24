'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useUserStore } from '@/stores/user-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { cn } from '@/lib/utils';
import { z } from 'zod';

const loginSchema = z.object({
  email: z.email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormData = z.infer<typeof loginSchema>;

interface LoginFormProps {
  /** On the operator console, where nobody registers. */
  console?: boolean;
}

function LoginFormContent({ console: atConsole = false }: LoginFormProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [generalError, setGeneralError] = useState('');

  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser, setLoading } = useUserStore();

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    setGeneralError('');
    setIsLoading(true);
    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        // Set user in store
        setUser(result.data.user);

        // Handle role-based redirects
        const redirectTo = searchParams.get('redirect');
        const user = result.data.user;

        if (atConsole) {
          router.push(
            redirectTo?.startsWith('/platform') ? redirectTo : '/platform'
          );
        } else if (user.role === 'VENDOR_OWNER') {
          // Admin users go to admin dashboard
          router.push(redirectTo || '/admin');
        } else {
          // Regular users go to homepage or specified redirect
          router.push(redirectTo || '/');
        }
      } else {
        setGeneralError(result.error || 'Login failed');
      }
    } catch {
      setGeneralError('An unexpected error occurred');
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md">
      {!atConsole && (
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-bold">Sign In</h2>
          <p className="mt-2 text-sm text-gray-600">
            Welcome back! Please sign in to your account.
          </p>
        </div>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          {generalError && (
            <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-700">
              {generalError}
            </div>
          )}

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email Address</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    placeholder="Enter your email"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Password</FormLabel>
                <FormControl>
                  <Input
                    type="password"
                    placeholder="Enter your password"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            disabled={isLoading}
            className={cn(
              'w-full text-white',
              atConsole
                ? 'bg-slate-900 hover:bg-slate-800'
                : 'bg-orange-600 hover:bg-orange-700'
            )}
          >
            {isLoading ? 'Signing In...' : 'Sign In'}
          </Button>

          {!atConsole && (
            <div className="text-center">
              <p className="text-sm text-gray-600">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => router.push('/auth/register')}
                  className="font-medium text-orange-600 hover:text-orange-700"
                >
                  Sign up here
                </button>
              </p>
            </div>
          )}
        </form>
      </Form>
    </div>
  );
}

export function LoginForm(props: LoginFormProps) {
  return (
    <Suspense fallback={<div className="text-center">Loading...</div>}>
      <LoginFormContent {...props} />
    </Suspense>
  );
}
