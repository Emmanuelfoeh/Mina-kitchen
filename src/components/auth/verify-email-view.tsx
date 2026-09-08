'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

/**
 * The page behind the confirmation link.
 *
 * It confirms on arrival rather than asking for a click. The person already
 * clicked — in their email client — and a second "are you sure" button on a
 * link they just followed is a step that only loses people. The one thing it
 * must not do is confirm twice, which React's development double-effect would
 * otherwise cause.
 */
export function VerifyEmailView() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';

  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState('Confirming your address…');
  const [next, setNext] = useState('/admin/onboarding');
  const attempted = useRef(false);

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;

    async function confirm() {
      if (!token) {
        setState('failed');
        setMessage('This confirmation link is missing its token.');
        return;
      }

      try {
        const response = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const body = await response.json();

        if (!response.ok) {
          setState('failed');
          setMessage(body.error ?? 'This confirmation link is not valid.');
          return;
        }

        setState('done');
        setMessage(body.message ?? 'Email confirmed.');
        setNext(body.data?.next ?? '/admin/onboarding');
        toast.success(body.message ?? 'Email confirmed');
      } catch {
        setState('failed');
        setMessage('Could not confirm your email. Try the link again.');
      }
    }

    confirm();
  }, [token]);

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>
          {state === 'done' ? 'You’re all set' : 'Confirming your email'}
        </CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {state === 'done' && (
          <Button className="w-full" onClick={() => router.push(next)}>
            Continue
          </Button>
        )}
        {state === 'failed' && (
          <>
            <p className="text-sm text-gray-600">
              If you already have an account, sign in and request a new
              confirmation email.
            </p>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => router.push('/admin/login')}
            >
              Go to sign in
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
