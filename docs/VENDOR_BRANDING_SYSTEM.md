# Vendor Branding System

## Overview

The Multi-Vendor Branded Frontend enables each restaurant/franchise to have their own unique branding, theme, and feature set based on their subscription plan. This system provides:

- **Dynamic Theme Colors**: Each vendor can customize primary, secondary, and accent colors
- **Custom Logos**: Vendors can upload and display their own logo
- **Conditional Feature Access**: Features are enabled/disabled based on vendor's plan
- **SEO Optimization**: Dynamic metadata and favicon per vendor

## Architecture

### 1. Vendor Provider (`VendorProvider`)

The `VendorProvider` wraps the entire application and provides vendor context to all components.

**Location**: `src/components/vendor/vendor-provider.tsx`

**Features**:

- Fetches vendor data based on current subdomain
- Injects CSS variables for vendor colors
- Provides hooks for accessing vendor data

**Usage**:

```tsx
// Already integrated in app/layout.tsx
<VendorProvider>
  <YourApp />
</VendorProvider>
```

### 2. Vendor Logo Component

**Location**: `src/components/vendor/vendor-logo.tsx`

Displays vendor's custom logo or falls back to a default icon with vendor's primary color.

**Props**:

- `size`: 'sm' | 'md' | 'lg' (default: 'md')
- `showName`: boolean (default: true)
- `className`: string (optional)

**Usage**:

```tsx
import { VendorLogo } from '@/components/vendor';

<VendorLogo size="lg" showName={true} />;
```

### 3. Feature Gate

**Location**: `src/components/vendor/feature-gate.tsx`

Conditionally render components based on vendor's plan.

**Plan Features**:

| Feature          | TRIAL | STARTER | PROFESSIONAL | ENTERPRISE |
| ---------------- | ----- | ------- | ------------ | ---------- |
| basic_menu       | ✅    | ✅      | ✅           | ✅         |
| basic_orders     | ✅    | ✅      | ✅           | ✅         |
| analytics        | ❌    | ✅      | ✅           | ✅         |
| marketing        | ❌    | ❌      | ✅           | ✅         |
| custom_domain    | ❌    | ❌      | ✅           | ✅         |
| advanced_reports | ❌    | ❌      | ✅           | ✅         |
| api_access       | ❌    | ❌      | ❌           | ✅         |
| white_label      | ❌    | ❌      | ❌           | ✅         |
| priority_support | ❌    | ❌      | ❌           | ✅         |

**Component Usage**:

```tsx
import { FeatureGate } from '@/components/vendor';

<FeatureGate feature="analytics" showUpgradeMessage={true}>
  <AnalyticsDashboard />
</FeatureGate>;
```

**Hook Usage**:

```tsx
import { useFeatureGate } from '@/components/vendor';

const hasMarketing = useFeatureGate('marketing');

if (hasMarketing) {
  // Show marketing tools
}
```

### 4. Vendor Context Hook

**Location**: `src/components/vendor/vendor-provider.tsx`

Access vendor data and branding in any component.

**Usage**:

```tsx
import { useVendorContext } from '@/components/vendor';

function MyComponent() {
  const { vendor, branding, isLoading } = useVendorContext();

  return (
    <div style={{ color: branding?.primaryColor }}>
      Welcome to {branding?.name}
    </div>
  );
}
```

### 5. Vendor Feature Hook

Access vendor plan and feature availability.

**Usage**:

```tsx
import { useVendorFeature } from '@/components/vendor';

function MyComponent() {
  const { plan, status, hasFeature, canUseFeature } = useVendorFeature();

  // Check if feature exists in plan
  const hasApi = hasFeature('api_access');

  // Check if vendor can use feature (includes status and trial checks)
  const canUseApi = canUseFeature('api_access');

  return <div>Current plan: {plan}</div>;
}
```

## CSS Variables

The system automatically injects CSS variables that you can use in your stylesheets:

```css
:root {
  --vendor-primary: #ef4444; /* Vendor's primary color */
  --vendor-secondary: #f97316; /* Vendor's secondary color */
  --vendor-accent: #eab308; /* Vendor's accent color */
}
```

**Usage in Components**:

```tsx
<div
  className="bg-[var(--vendor-primary)] text-white"
  style={{ borderColor: 'var(--vendor-accent)' }}
>
  Branded Content
</div>
```

## Dynamic Metadata

**Location**: `src/lib/vendor-metadata.ts`

Generate vendor-specific SEO metadata for pages.

**Usage**:

```tsx
import { Metadata } from 'next';
import { generateVendorMetadata } from '@/lib/vendor-metadata';

export async function generateMetadata(): Promise<Metadata> {
  return generateVendorMetadata('Custom Page Title', 'Custom page description');
}
```

**Generated Metadata Includes**:

- Title with vendor name
- Description with vendor context
- OpenGraph tags with vendor logo
- Twitter card with vendor branding
- Dynamic favicon from vendor settings

## Navigation Integration

The navigation components have been updated to use vendor branding:

**Main Navigation** (`src/components/navigation/main-nav.tsx`):

- Uses `VendorLogo` component
- Displays vendor's logo and name

**Footer** (`src/components/navigation/footer.tsx`):

- Shows vendor's business contact information
- Displays vendor name in copyright notice

## Example: Admin Dashboard

**Location**: `src/app/admin/dashboard/page.tsx`

Shows how to combine multiple vendor features:

- Dynamic page metadata
- Feature-gated components
- Plan-based UI rendering

```tsx
import { VendorDashboardFeatures } from '@/components/vendor';

export default function AdminDashboard() {
  return <VendorDashboardFeatures />;
}
```

## Subdomain Routing

The system uses middleware to extract the vendor subdomain:

**Middleware** (`middleware.ts`):

- Extracts subdomain from hostname
- Sets `x-vendor-subdomain` header
- Makes vendor information available to all routes

**Example Subdomains**:

- `app.yourdomain.com` → Default vendor
- `jollofhub.yourdomain.com` → JollofHub vendor
- `localhost` → Default vendor (for development)

## Testing Vendor Branding

### Development Setup

1. **Create Test Vendors**: Use the vendor management API to create test vendors

   ```bash
   curl -X POST http://localhost:3000/api/admin/vendors \
     -H "Authorization: Bearer YOUR_SUPER_ADMIN_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{
       "name": "JollofHub",
       "subdomain": "jollofhub",
       "primaryColor": "#dc2626",
       "secondaryColor": "#f59e0b",
       "accentColor": "#10b981",
       "businessEmail": "contact@jollofhub.com",
       "businessPhone": "+1234567890"
     }'
   ```

2. **Update /etc/hosts**: Add local subdomain entries

   ```
   127.0.0.1 jollofhub.localhost
   127.0.0.1 app.localhost
   ```

3. **Access Vendor Sites**:
   - http://app.localhost:3000 → Default vendor
   - http://jollofhub.localhost:3000 → JollofHub vendor

### Verification Checklist

- [ ] Logo changes based on vendor
- [ ] Primary color reflects in navigation
- [ ] Footer shows vendor contact info
- [ ] CSS variables are updated
- [ ] Features are gated based on plan
- [ ] Metadata includes vendor name
- [ ] Trial expiration is enforced

## Best Practices

1. **Always Use Context**: Access vendor data through `useVendorContext()` instead of direct API calls

2. **Feature Gates**: Wrap premium features in `<FeatureGate>` components

3. **CSS Variables**: Use `var(--vendor-primary)` for dynamic theming instead of hardcoded colors

4. **Loading States**: VendorProvider handles loading, but check `isLoading` in your components

5. **Fallbacks**: Always provide fallback values for vendor data

   ```tsx
   const vendorName = branding?.name || 'Mina Kitchen';
   ```

6. **Server Components**: Use `getCurrentVendor()` from `src/lib/vendor-context.ts` in Server Components

## API Endpoints

### Public Vendor API

- `GET /api/vendor/current` - Get current vendor branding (public)

### Super Admin APIs

- `GET /api/admin/vendors` - List all vendors
- `POST /api/admin/vendors` - Create new vendor
- `GET /api/admin/vendors/[id]` - Get vendor details
- `PATCH /api/admin/vendors/[id]` - Update vendor
- `DELETE /api/admin/vendors/[id]` - Delete vendor

## Future Enhancements

- [ ] Custom CSS per vendor
- [ ] Custom font uploads
- [ ] Email template branding
- [ ] White-label mobile apps
- [ ] Vendor-specific translations
- [ ] Custom domain SSL management
- [ ] Vendor analytics dashboard
