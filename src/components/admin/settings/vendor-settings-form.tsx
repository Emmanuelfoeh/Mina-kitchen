'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useLaunched } from '@/components/providers/launch-provider';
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
import { Skeleton } from '@/components/ui/skeleton';

/**
 * The page a vendor uses to change their own storefront.
 *
 * Everything here was previously a platform-admin-only field, which meant a
 * restaurant had to email the platform owner to change its logo.
 */

interface VendorProfile {
  name: string;
  logo: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  businessEmail: string;
  businessPhone: string;
  description: string;
  headline: string;
  tagline: string;
  heroImage: string;
  story: string;
  openingHours: string[];
  servesCuisine: string[];
  priceRange: string;
  socialLinks: string[];
  address: {
    streetAddress: string;
    addressLocality: string;
    addressRegion: string;
    postalCode: string;
    addressCountry: string;
  } | null;
  subdomain: string;
  customDomain: string | null;
  plan: string;
  status: string;
}

const EMPTY_ADDRESS = {
  streetAddress: '',
  addressLocality: '',
  addressRegion: '',
  postalCode: '',
  addressCountry: '',
};

/** Turn `["Mo-Fr 09:00-17:00", …]` into one line each, and back. */
function linesToArray(value: string): string[] {
  return value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

export function VendorSettingsForm() {
  const [profile, setProfile] = useState<VendorProfile | null>(null);
  const [hoursText, setHoursText] = useState('');
  const [cuisineText, setCuisineText] = useState('');
  const [socialText, setSocialText] = useState('');
  const [saving, setSaving] = useState(false);
  const customDomains = useLaunched('customDomains');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch('/api/admin/vendor');
        const body = await response.json();
        if (cancelled) return;

        if (!response.ok) {
          toast.error(body.error ?? 'Could not load settings');
          return;
        }

        setProfile(body.data);
        setHoursText((body.data.openingHours ?? []).join('\n'));
        setCuisineText((body.data.servesCuisine ?? []).join(', '));
        setSocialText((body.data.socialLinks ?? []).join('\n'));
      } catch {
        if (!cancelled) toast.error('Could not load settings');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  function set<K extends keyof VendorProfile>(key: K, value: VendorProfile[K]) {
    setProfile(current => (current ? { ...current, [key]: value } : current));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!profile) return;

    setSaving(true);
    setFieldErrors({});

    const address = profile.address ?? EMPTY_ADDRESS;
    const hasAddress = Object.values(address).some(Boolean);

    try {
      const response = await fetch('/api/admin/vendor', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: profile.name,
          logo: profile.logo,
          primaryColor: profile.primaryColor,
          secondaryColor: profile.secondaryColor,
          accentColor: profile.accentColor,
          businessEmail: profile.businessEmail,
          businessPhone: profile.businessPhone,
          description: profile.description,
          headline: profile.headline,
          tagline: profile.tagline,
          heroImage: profile.heroImage,
          story: profile.story,
          openingHours: linesToArray(hoursText),
          servesCuisine: cuisineText
            .split(',')
            .map(part => part.trim())
            .filter(Boolean),
          socialLinks: linesToArray(socialText),
          priceRange: profile.priceRange || undefined,
          ...(hasAddress ? { address } : {}),
        }),
      });

      const body = await response.json();

      if (!response.ok) {
        // Zod issues carry the field path, so the message lands next to the
        // input that caused it rather than in a generic banner.
        if (Array.isArray(body.details)) {
          const errors: Record<string, string> = {};
          for (const issue of body.details) {
            errors[issue.path.join('.')] = issue.message;
          }
          setFieldErrors(errors);
        }
        toast.error(body.error ?? 'Could not save settings');
        return;
      }

      setProfile(body.data);
      toast.success(body.message ?? 'Settings saved');
    } catch {
      toast.error('Could not save settings');
    } finally {
      setSaving(false);
    }
  }

  if (!profile) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const address = profile.address ?? EMPTY_ADDRESS;

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Storefront</CardTitle>
          <CardDescription>
            How your store introduces itself to diners.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field
            id="name"
            label="Restaurant name"
            value={profile.name}
            onChange={value => set('name', value)}
            error={fieldErrors.name}
          />
          <Field
            id="logo"
            label="Logo URL"
            value={profile.logo}
            placeholder="https://…"
            onChange={value => set('logo', value)}
            error={fieldErrors.logo}
          />

          <Field
            id="headline"
            label="Home page headline"
            placeholder={`Fresh food from ${profile.name || 'your kitchen'}`}
            value={profile.headline}
            onChange={value => set('headline', value)}
            error={fieldErrors.headline}
          />

          <div className="space-y-2">
            <Label htmlFor="tagline">Home page tagline</Label>
            <textarea
              id="tagline"
              className="min-h-16 w-full rounded-md border border-gray-200 p-2 text-sm"
              placeholder="One line under the headline, on your home page."
              value={profile.tagline}
              onChange={event => set('tagline', event.target.value)}
            />
            {fieldErrors.tagline && (
              <p className="text-sm text-red-600">{fieldErrors.tagline}</p>
            )}
          </div>

          <Field
            id="heroImage"
            label="Home page image URL"
            placeholder="https://…"
            value={profile.heroImage}
            onChange={value => set('heroImage', value)}
            error={fieldErrors.heroImage}
          />

          <div className="space-y-2">
            <Label htmlFor="story">Your story</Label>
            <textarea
              id="story"
              className="border-input min-h-32 w-full rounded-md border p-2 text-sm"
              placeholder="Shown on your About page. Who you are, what you cook, why."
              value={profile.story}
              onChange={event => set('story', event.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Leave it blank and the About page simply shows less — it will
              never make something up on your behalf.
            </p>
            {fieldErrors.story && (
              <p className="text-danger-fg text-sm">{fieldErrors.story}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              className="min-h-24 w-full rounded-md border border-gray-200 p-2 text-sm"
              value={profile.description}
              onChange={event => set('description', event.target.value)}
            />
            {fieldErrors.description && (
              <p className="text-sm text-red-600">{fieldErrors.description}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ['primaryColor', 'Primary'],
                ['secondaryColor', 'Secondary'],
                ['accentColor', 'Accent'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-2">
                <Label htmlFor={key}>{label} colour</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`${label} colour swatch`}
                    className="h-9 w-10 cursor-pointer rounded border border-gray-200"
                    value={profile[key]}
                    onChange={event => set(key, event.target.value)}
                  />
                  <Input
                    id={key}
                    value={profile[key]}
                    onChange={event => set(key, event.target.value)}
                  />
                </div>
                {fieldErrors[key] && (
                  <p className="text-sm text-red-600">{fieldErrors[key]}</p>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Business details</CardTitle>
          <CardDescription>
            Used on your storefront and in search results.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="businessEmail"
              label="Contact email"
              type="email"
              value={profile.businessEmail}
              onChange={value => set('businessEmail', value)}
              error={fieldErrors.businessEmail}
            />
            <Field
              id="businessPhone"
              label="Contact phone"
              value={profile.businessPhone}
              onChange={value => set('businessPhone', value)}
              error={fieldErrors.businessPhone}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="streetAddress"
              label="Street address"
              value={address.streetAddress}
              onChange={value =>
                set('address', { ...address, streetAddress: value })
              }
            />
            <Field
              id="addressLocality"
              label="City"
              value={address.addressLocality}
              onChange={value =>
                set('address', { ...address, addressLocality: value })
              }
            />
            <Field
              id="addressRegion"
              label="Province / state"
              value={address.addressRegion}
              onChange={value =>
                set('address', { ...address, addressRegion: value })
              }
            />
            <Field
              id="postalCode"
              label="Postal code"
              value={address.postalCode}
              onChange={value =>
                set('address', { ...address, postalCode: value })
              }
            />
            <Field
              id="addressCountry"
              label="Country code"
              placeholder="CA"
              value={address.addressCountry}
              onChange={value =>
                set('address', {
                  ...address,
                  addressCountry: value.toUpperCase(),
                })
              }
            />
            <Field
              id="priceRange"
              label="Price range"
              placeholder="$$"
              value={profile.priceRange}
              onChange={value => set('priceRange', value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="openingHours">Opening hours</Label>
            <textarea
              id="openingHours"
              className="min-h-24 w-full rounded-md border border-gray-200 p-2 font-mono text-sm"
              placeholder={'Mo-Fr 11:00-22:00\nSa-Su 12:00-23:00'}
              value={hoursText}
              onChange={event => setHoursText(event.target.value)}
            />
            <p className="text-xs text-gray-500">
              One range per line, in the form <code>Mo-Fr 11:00-22:00</code>.
              These are published as structured data, so search engines can show
              your hours.
            </p>
            {Object.entries(fieldErrors)
              .filter(([key]) => key.startsWith('openingHours'))
              .map(([key, message]) => (
                <p key={key} className="text-sm text-red-600">
                  {message}
                </p>
              ))}
          </div>

          <Field
            id="servesCuisine"
            label="Cuisines"
            placeholder="Ghanaian, Nigerian"
            value={cuisineText}
            onChange={setCuisineText}
          />

          <div className="space-y-2">
            <Label htmlFor="socialLinks">Social profiles</Label>
            <textarea
              id="socialLinks"
              className="min-h-20 w-full rounded-md border border-gray-200 p-2 text-sm"
              placeholder={'https://instagram.com/…\nhttps://facebook.com/…'}
              value={socialText}
              onChange={event => setSocialText(event.target.value)}
            />
            {Object.entries(fieldErrors)
              .filter(([key]) => key.startsWith('socialLinks'))
              .map(([key, message]) => (
                <p key={key} className="text-sm text-red-600">
                  {message}
                </p>
              ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
          <CardDescription>
            Set by the platform. Contact support to change these.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
          <ReadOnly label="Web address" value={`${profile.subdomain}`} />
          {customDomains && (
            <ReadOnly
              label="Custom domain"
              value={profile.customDomain ?? '—'}
            />
          )}
          <ReadOnly label="Plan" value={profile.plan} />
          <ReadOnly label="Status" value={profile.status} />
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  type = 'text',
  placeholder,
}: Readonly<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  placeholder?: string;
}>) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function ReadOnly({
  label,
  value,
}: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <p className="text-xs tracking-wide text-gray-500 uppercase">{label}</p>
      <p className="mt-1 font-medium text-gray-900">{value}</p>
    </div>
  );
}
