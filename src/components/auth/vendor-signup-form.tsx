'use client';

import { useEffect, useMemo, useState } from 'react';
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
import { suggestSubdomain } from '@/lib/subdomain';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '@/lib/money';

/**
 * Vendor signup.
 *
 * The subdomain is the part people get wrong, so it is prefilled from the
 * restaurant name and checked while they type — finding out an address is
 * taken after filling in a password is the step where signups are abandoned.
 */

type Availability =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'free' }
  | { state: 'taken'; reason: string };

export function VendorSignupForm() {
  const [restaurantName, setRestaurantName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [subdomainEdited, setSubdomainEdited] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [currency, setCurrency] = useState<SupportedCurrency>(DEFAULT_CURRENCY);
  const [password, setPassword] = useState('');
  const [availability, setAvailability] = useState<Availability>({
    state: 'idle',
  });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ email: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Suggest an address until they choose their own, then leave it alone.
  const suggestion = useMemo(
    () => suggestSubdomain(restaurantName),
    [restaurantName]
  );
  const effectiveSubdomain = subdomainEdited ? subdomain : suggestion;

  useEffect(() => {
    if (!effectiveSubdomain) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- tracks the debounced lookup below
      setAvailability({ state: 'idle' });
      return;
    }

    setAvailability({ state: 'checking' });
    const controller = new AbortController();
    // Debounced: one request per pause, not one per keystroke.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/vendors/signup?subdomain=${encodeURIComponent(effectiveSubdomain)}`,
          { signal: controller.signal }
        );
        const body = await response.json();
        setAvailability(
          body.available
            ? { state: 'free' }
            : { state: 'taken', reason: body.reason ?? 'Not available' }
        );
      } catch {
        // An aborted or failed check must not block the form; the server
        // decides for real on submit.
        setAvailability({ state: 'idle' });
      }
    }, 400);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [effectiveSubdomain]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setFieldErrors({});

    try {
      const response = await fetch('/api/vendors/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantName,
          subdomain: effectiveSubdomain,
          ownerName,
          email,
          password,
          businessPhone,
          currency,
        }),
      });
      const body = await response.json();

      if (!response.ok) {
        if (Array.isArray(body.details)) {
          const errors: Record<string, string> = {};
          for (const issue of body.details) errors[issue.field] = issue.message;
          setFieldErrors(errors);
        }
        if (body.field)
          setFieldErrors(prev => ({ ...prev, [body.field]: body.error }));
        toast.error(body.error ?? 'Could not sign you up');
        return;
      }

      setDone({ email: body.data.email });
      if (!body.data.verificationEmailSent) {
        toast.error(body.message);
      }
    } catch {
      toast.error('Could not sign you up');
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>Check your email</CardTitle>
          <CardDescription>
            We’ve sent a confirmation link to <strong>{done.email}</strong>.
            Your store stays private until you follow it.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>Start selling</CardTitle>
        <CardDescription>
          Set up your storefront. No card needed to start.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="restaurantName">Restaurant name</Label>
            <Input
              id="restaurantName"
              required
              value={restaurantName}
              onChange={event => setRestaurantName(event.target.value)}
            />
            {fieldErrors.restaurantName && (
              <p className="text-sm text-red-600">
                {fieldErrors.restaurantName}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="subdomain">Your web address</Label>
            <div className="flex items-center gap-2">
              <Input
                id="subdomain"
                required
                value={effectiveSubdomain}
                onChange={event => {
                  setSubdomainEdited(true);
                  setSubdomain(event.target.value.toLowerCase());
                }}
              />
              <span className="text-sm whitespace-nowrap text-gray-500">
                .minakitchen.ca
              </span>
            </div>
            {availability.state === 'checking' && (
              <p className="text-sm text-gray-500">Checking…</p>
            )}
            {availability.state === 'free' && (
              <p className="text-sm text-green-700">That address is free.</p>
            )}
            {availability.state === 'taken' && (
              <p className="text-sm text-red-600">{availability.reason}</p>
            )}
            {fieldErrors.subdomain && (
              <p className="text-sm text-red-600">{fieldErrors.subdomain}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ownerName">Your name</Label>
              <Input
                id="ownerName"
                required
                value={ownerName}
                onChange={event => setOwnerName(event.target.value)}
              />
              {fieldErrors.ownerName && (
                <p className="text-sm text-red-600">{fieldErrors.ownerName}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="businessPhone">Phone</Label>
              <Input
                id="businessPhone"
                required
                value={businessPhone}
                onChange={event => setBusinessPhone(event.target.value)}
              />
              {fieldErrors.businessPhone && (
                <p className="text-sm text-red-600">
                  {fieldErrors.businessPhone}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="currency">What you sell in</Label>
            <select
              id="currency"
              className="border-input bg-background focus-visible:ring-brand-ring h-10 w-full rounded-md border px-3 text-sm focus-visible:ring-[3px] focus-visible:outline-none"
              value={currency}
              onChange={event =>
                setCurrency(event.target.value as SupportedCurrency)
              }
            >
              {Object.entries(SUPPORTED_CURRENCIES).map(([code, label]) => (
                <option key={code} value={code}>
                  {label} ({code})
                </option>
              ))}
            </select>
            <p className="text-muted-foreground text-xs">
              Every price on your menu is in this currency. Changing it later
              does not convert anything, so it is worth getting right now — ask
              us if you need it changed.
            </p>
            {fieldErrors.currency && (
              <p className="text-sm text-red-600">{fieldErrors.currency}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={event => setEmail(event.target.value)}
            />
            {fieldErrors.email && (
              <p className="text-sm text-red-600">{fieldErrors.email}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={event => setPassword(event.target.value)}
            />
            {fieldErrors.password && (
              <p className="text-sm text-red-600">{fieldErrors.password}</p>
            )}
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={submitting || availability.state === 'taken'}
          >
            {submitting ? 'Creating your store…' : 'Create my store'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
