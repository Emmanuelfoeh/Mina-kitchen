import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, changedFields, recordAudit } from '@/lib/audit';
import { safeJsonParse } from '@/lib/query-params';
import { withVendor } from '@/lib/request-context';

/**
 * A vendor's own record.
 *
 * Until now the only way to change a store's name or colours was
 * `PATCH /api/admin/vendors/[id]`, which is `requirePlatformAdmin` — so a
 * vendor had to ask the platform owner to change their own logo. That is the
 * definition of a platform that does not scale.
 *
 * This is the same data through a different door: the vendor is resolved from
 * the request host, the client is bound to it, and the id is never taken from
 * the URL — so there is no id to tamper with.
 */

/** #rrggbb only — the value is written into a CSS custom property. */
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour like #FF6B35');

/**
 * Opening hours in schema.org form, e.g. `Mo-Th 11:00-22:00`. Validated
 * because it is emitted into structured data, where a malformed entry is
 * worse than a missing one.
 */
const openingHours = z
  .string()
  .regex(
    /^(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?(,(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?)*\s+([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/,
    'Use the form "Mo-Fr 11:00-22:00"'
  );

/**
 * What a vendor may change about itself.
 *
 * An allowlist, not an exclusion list. `subdomain` and `customDomain` are the
 * store's identity and are claimed, not edited — a custom domain needs the
 * verification flow that does not exist yet, and letting a vendor point one at
 * an address they do not own is a hijacking vector. `plan`, `status`,
 * `billingCycle` and `trialEndsAt` are the commercial relationship: a vendor
 * that could set its own status could un-suspend itself.
 */
const vendorProfileSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100).optional(),
  logo: z.url('Logo must be a URL').or(z.literal('')).optional(),
  primaryColor: hexColor.optional(),
  secondaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  businessEmail: z.email('Invalid email').optional(),
  businessPhone: z.string().min(1, 'Phone is required').max(40).optional(),
  description: z.string().max(2000).optional(),

  /**
   * Storefront hero copy. Optional, and the home page falls back to generic
   * wording without them — a vendor who never opens this page still gets a
   * storefront that reads as theirs rather than as somebody else's.
   */
  tagline: z.string().max(140).optional(),
  headline: z.string().max(120).optional(),
  heroImage: z.url('Must be an image URL').or(z.literal('')).optional(),

  /**
   * The vendor's own words for /about.
   *
   * Needed because that page had no per-vendor source at all: it shipped one
   * restaurant's story — a chef's journey across oceans, "15+ Years
   * Experience" — to every storefront on the platform. Blank is a fine
   * answer; the page renders a short honest version instead of inventing one.
   */
  story: z.string().max(5000).optional(),

  address: z
    .object({
      streetAddress: z.string().min(1),
      addressLocality: z.string().min(1),
      addressRegion: z.string().min(1),
      postalCode: z.string().min(1),
      addressCountry: z.string().min(2).max(2),
    })
    .optional(),
  openingHours: z.array(openingHours).max(7).optional(),
  servesCuisine: z.array(z.string().min(1)).max(20).optional(),
  priceRange: z.string().max(10).optional(),
  socialLinks: z.array(z.url()).max(10).optional(),
});

/** The keys that live inside the `settings` JSON blob rather than on columns. */
const SETTINGS_KEYS = [
  'tagline',
  'headline',
  'heroImage',
  'story',
  'address',
  'openingHours',
  'servesCuisine',
  'priceRange',
  'socialLinks',
] as const;

const COLUMN_KEYS = [
  'name',
  'logo',
  'primaryColor',
  'secondaryColor',
  'accentColor',
  'businessEmail',
  'businessPhone',
  'description',
] as const;

type Profile = z.infer<typeof vendorProfileSchema>;

/** The shape both handlers return, so the form reads back what it wrote. */
function toProfile(vendor: {
  name: string;
  subdomain: string;
  customDomain: string | null;
  logo: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  businessEmail: string;
  businessPhone: string;
  description: string | null;
  plan: string;
  status: string;
  settings: string;
}) {
  const settings = safeJsonParse<Record<string, unknown>>(vendor.settings, {});

  return {
    name: vendor.name,
    logo: vendor.logo ?? '',
    primaryColor: vendor.primaryColor,
    secondaryColor: vendor.secondaryColor,
    accentColor: vendor.accentColor,
    businessEmail: vendor.businessEmail,
    businessPhone: vendor.businessPhone,
    description: vendor.description ?? '',

    tagline: settings.tagline ?? '',
    headline: settings.headline ?? '',
    heroImage: settings.heroImage ?? '',
    story: settings.story ?? '',

    address: settings.address ?? null,
    openingHours: settings.openingHours ?? [],
    servesCuisine: settings.servesCuisine ?? [],
    priceRange: settings.priceRange ?? '',
    socialLinks: settings.socialLinks ?? [],

    // Read-only here, but the page needs them to show what it cannot change
    // and why.
    subdomain: vendor.subdomain,
    customDomain: vendor.customDomain,
    plan: vendor.plan,
    status: vendor.status,
  };
}

export const GET = withVendor(
  { capability: 'settings:write' },
  async (_request: NextRequest, { db, vendor }) => {
    const record = await db.vendor.findFirst({ where: { id: vendor.id } });

    if (!record) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: toProfile(record) });
  }
);

export const PATCH = withVendor(
  { capability: 'settings:write' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      const body = await request.json();
      const input: Profile = vendorProfileSchema.parse(body);

      const existing = await db.vendor.findFirst({ where: { id: vendor.id } });
      if (!existing) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      const columns: Record<string, unknown> = {};
      for (const key of COLUMN_KEYS) {
        if (input[key] === undefined) continue;
        // Empty means "unset" for the nullable columns; storing '' would put a
        // blank string in a logo tag rather than falling back.
        columns[key] =
          (key === 'logo' || key === 'description') && input[key] === ''
            ? null
            : input[key];
      }

      // Merged, not replaced: `settings` also holds keys this endpoint has no
      // business knowing about (plan limits, feature flags), and a wholesale
      // write would silently drop them.
      const currentSettings = safeJsonParse<Record<string, unknown>>(
        existing.settings,
        {}
      );
      const nextSettings = { ...currentSettings };
      let settingsTouched = false;
      for (const key of SETTINGS_KEYS) {
        if (input[key] === undefined) continue;
        nextSettings[key] = input[key];
        settingsTouched = true;
      }

      const updated = await db.vendor.update({
        where: { id: vendor.id },
        data: {
          ...columns,
          ...(settingsTouched
            ? { settings: JSON.stringify(nextSettings) }
            : {}),
        },
      });

      const diff = changedFields(
        { ...existing, settings: currentSettings } as unknown as Record<
          string,
          unknown
        >,
        { ...updated, settings: nextSettings } as unknown as Record<
          string,
          unknown
        >
      );

      await recordAudit({
        action: AuditAction.VendorSettingsUpdated,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'Vendor', id: vendor.id, label: updated.name },
        before: diff.before,
        after: diff.after,
      });

      return NextResponse.json({
        success: true,
        data: toProfile(updated),
        message: 'Settings saved',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Update vendor settings error:', error);
      return NextResponse.json(
        { error: 'Failed to save settings' },
        { status: 500 }
      );
    }
  }
);
