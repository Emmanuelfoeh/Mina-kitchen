'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Preview {
  email: string;
  role: 'VENDOR_STAFF' | 'VENDOR_OWNER';
  vendorName: string;
  expiresAt: string;
  /** They already have an account here, so they keep their password. */
  hasAccount: boolean;
  name: string | null;
}

const ROLE_LABELS: Record<Preview['role'], string> = {
  VENDOR_STAFF: 'staff',
  VENDOR_OWNER: 'an owner',
};

export function AcceptInvitationForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';

  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Checked before the form renders, so an expired link says so rather than
  // taking a password and then refusing it.
  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (!token) {
        setProblem('This invitation link is missing its token.');
        return;
      }

      try {
        const response = await fetch(
          `/api/auth/accept-invitation?token=${encodeURIComponent(token)}`
        );
        const body = await response.json();
        if (cancelled) return;

        if (!response.ok || !body.valid) {
          setProblem(body.error ?? 'This invitation link is not valid.');
          return;
        }

        setPreview(body.data);
        setName(body.data.name ?? '');
      } catch {
        if (!cancelled) setProblem('Could not check this invitation.');
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/accept-invitation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          preview?.hasAccount ? { token } : { token, name, password }
        ),
      });
      const body = await response.json();

      if (!response.ok) {
        toast.error(body.error ?? 'Could not accept the invitation');
        return;
      }

      toast.success(body.message ?? 'Welcome aboard');
      router.push('/admin');
    } catch {
      toast.error('Could not accept the invitation');
    } finally {
      setSubmitting(false);
    }
  }

  if (problem) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>Invitation unavailable</CardTitle>
          <CardDescription>{problem}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => router.push('/')}>
            Go to the storefront
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!preview) {
    return (
      <p className="text-center text-sm text-gray-500">
        Checking your invitation…
      </p>
    );
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Join {preview.vendorName}</CardTitle>
        <CardDescription>
          You’ve been invited as {ROLE_LABELS[preview.role]} using{' '}
          <strong>{preview.email}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {preview.hasAccount ? (
            <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-600">
              You already have an account here, so keep using your current
              password — accepting just gives you the new role.
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="name">Your name</Label>
                <Input
                  id="name"
                  required
                  value={name}
                  onChange={event => setName(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Choose a password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                />
                <p className="text-xs text-gray-500">At least 8 characters.</p>
              </div>
            </>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Joining…' : 'Accept invitation'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
