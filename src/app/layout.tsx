import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Geist, Geist_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/components/auth/auth-provider';
import { ConditionalNav } from '@/components/navigation/conditional-nav';
import { ConditionalFooter } from '@/components/navigation/conditional-footer';
import { NavigationTracker } from '@/components/navigation/navigation-tracker';
import { ConditionalCartSidebar } from '@/components/cart';
import { SkipLink } from '@/components/ui/skip-link';
// import { ContrastChecker } from '@/components/ui/contrast-checker';
import { AccessibilityProvider } from '@/components/accessibility/accessibility-provider';
import {
  AnalyticsProvider,
  AnalyticsScript,
} from '@/components/analytics/analytics-provider';
// import { AnalyticsDebugPanel } from '@/components/analytics/analytics-debug-panel';
import {
  generateMetadata as buildMetadata,
  generateOrganizationSchema,
  generateWebsiteSchema,
} from '@/lib/metadata';
import { getRequestBaseUrl } from '@/lib/vendor-metadata';
import {
  getBrandVendor,
  getCurrentVendor,
  isMarketingRequest,
  publicBranding,
} from '@/lib/vendor-context';
import { brandStyle } from '@/lib/brand';
import { launchState } from '@/lib/launch';
import { LaunchProvider } from '@/components/providers/launch-provider';
import { QueryProvider } from '@/components/providers/query-provider';
import { ErrorBoundary } from '@/components/error-boundary';
import { VendorProvider } from '@/components/vendor/vendor-provider';
import { StorefrontNotice } from '@/components/vendor/storefront-notice';
import {
  MarketingFooter,
  MarketingNav,
} from '@/components/navigation/marketing-chrome';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  display: 'swap',
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  // Title, description and OG image come from the vendor being served. This
  // was hardcoded to one restaurant, so every store on the platform shipped
  // "Mina Kitchen — Authentic African Cuisine in Toronto" as its own title.
  const [baseUrl, vendor, marketing] = await Promise.all([
    getRequestBaseUrl(),
    getCurrentVendor(),
    isMarketingRequest(),
  ]);

  // The platform's own host is not a restaurant, and must not describe itself
  // as one. Without this the apex would sell online ordering under the name of
  // whichever vendor happened to be the fallback.
  const platformName = process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Mina Platform';

  const name = marketing ? platformName : (vendor?.name ?? 'Mina Kitchen');
  const description = marketing
    ? `${platformName} gives your restaurant its own online ordering site — your name, your colours, your menu.`
    : (vendor?.description ??
      `Order online from ${name}. Fresh ingredients, bold flavours, delivered to your door.`);

  return buildMetadata({
    title: name,
    description,
    keywords: marketing
      ? [platformName, 'online ordering for restaurants', 'restaurant website']
      : [name, 'food delivery', 'online ordering', 'restaurant'],
    url: '/',
    type: 'website',
    baseUrl,
    ...(vendor?.logo ? { image: vendor.logo } : {}),
  });
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [baseUrl, vendor, brandVendor, marketing] = await Promise.all([
    getRequestBaseUrl(),
    getCurrentVendor(),
    getBrandVendor(),
    isMarketingRequest(),
  ]);

  // Structured data describes the store actually being served. Emitted only
  // when the vendor resolves — publishing another restaurant's address and
  // founder to search engines is worse than publishing none.
  const organizationSchema = vendor
    ? generateOrganizationSchema(vendor, baseUrl)
    : null;
  const websiteSchema = vendor ? generateWebsiteSchema(vendor, baseUrl) : null;

  // Middleware mints a nonce per response and names it in the CSP. Every
  // inline script below has to carry it or the browser will refuse to run it
  // once the policy moves from Report-Only to enforcing.
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    // The vendor's colour is rendered here, in the first byte of HTML, rather
    // than assigned by an effect after `/api/vendor/current` answers. It used
    // to be the latter, which meant every storefront painted the platform
    // default and then repainted once the fetch landed — and since nothing in
    // the CSS read the variable it set, the repaint changed nothing anyway.
    <html lang="en" style={brandStyle(brandVendor)}>
      <head>
        <AnalyticsScript nonce={nonce} />
        {/* Structured Data */}
        {organizationSchema && (
          <script
            type="application/ld+json"
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(organizationSchema),
            }}
          />
        )}
        {websiteSchema && (
          <script
            type="application/ld+json"
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(websiteSchema),
            }}
          />
        )}
        {/* Preconnect to external domains */}
        <link rel="preconnect" href="https://images.unsplash.com" />
        <link rel="preconnect" href="https://lh3.googleusercontent.com" />
        <link rel="dns-prefetch" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <SkipLink href="#main-content">Skip to main content</SkipLink>
        <LaunchProvider value={launchState()}>
          <AccessibilityProvider>
            <QueryProvider>
              <VendorProvider initialVendor={publicBranding(brandVendor)}>
                <ErrorBoundary>
                  <AnalyticsProvider>
                    <AuthProvider>
                      <NavigationTracker />
                      <StorefrontNotice vendor={vendor} />
                      {marketing ? <MarketingNav /> : <ConditionalNav />}
                      <main id="main-content" tabIndex={-1}>
                        {children}
                      </main>
                      {marketing ? <MarketingFooter /> : <ConditionalFooter />}
                      <ConditionalCartSidebar marketing={marketing} />
                      <Toaster position="top-right" />
                      {/* <AnalyticsDebugPanel /> */}
                      {/* <ContrastChecker /> */}
                    </AuthProvider>
                  </AnalyticsProvider>
                </ErrorBoundary>
              </VendorProvider>
            </QueryProvider>
          </AccessibilityProvider>
        </LaunchProvider>
      </body>
    </html>
  );
}
