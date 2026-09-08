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
import { getCurrentVendor } from '@/lib/vendor-context';
import { QueryProvider } from '@/components/providers/query-provider';
import { ErrorBoundary } from '@/components/error-boundary';
import { VendorProvider } from '@/components/vendor/vendor-provider';
import { StorefrontNotice } from '@/components/vendor/storefront-notice';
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
  const [baseUrl, vendor] = await Promise.all([
    getRequestBaseUrl(),
    getCurrentVendor(),
  ]);

  const name = vendor?.name ?? 'Mina Kitchen';
  const description =
    vendor?.description ??
    `Order online from ${name}. Fresh ingredients, bold flavours, delivered to your door.`;

  return buildMetadata({
    title: name,
    description,
    keywords: [name, 'food delivery', 'online ordering', 'restaurant'],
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
  const [baseUrl, vendor] = await Promise.all([
    getRequestBaseUrl(),
    getCurrentVendor(),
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
    <html lang="en">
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
        <AccessibilityProvider>
          <QueryProvider>
            <VendorProvider>
              <ErrorBoundary>
                <AnalyticsProvider>
                  <AuthProvider>
                    <NavigationTracker />
                    <StorefrontNotice />
                    <ConditionalNav />
                    <main id="main-content" tabIndex={-1}>
                      {children}
                    </main>
                    <ConditionalFooter />
                    <ConditionalCartSidebar />
                    <Toaster position="top-right" />
                    {/* <AnalyticsDebugPanel /> */}
                    {/* <ContrastChecker /> */}
                  </AuthProvider>
                </AnalyticsProvider>
              </ErrorBoundary>
            </VendorProvider>
          </QueryProvider>
        </AccessibilityProvider>
      </body>
    </html>
  );
}
