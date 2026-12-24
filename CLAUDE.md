# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Mina's Kitchen is a **multi-vendor (white-label) food ordering platform** for West African cuisine, built on Next.js 16 (App Router), React 19, TypeScript, Prisma 7, and PostgreSQL. A single deployment serves many restaurant brands, each isolated by `vendorId` and resolved from the request hostname.

## Commands

Package manager is **pnpm** (see `pnpm-lock.yaml` / `pnpm-workspace.yaml`).

```bash
pnpm dev                 # Start dev server (http://localhost:3000)
pnpm build               # prisma generate + next build
pnpm lint                # ESLint
pnpm lint:fix            # ESLint with --fix
pnpm format              # Prettier write
pnpm type-check          # tsc --noEmit

pnpm test                # Jest (jsdom)
pnpm test:watch          # Jest watch mode
pnpm test:coverage       # Jest with coverage
pnpm test -- path/to/file.test.ts          # Run a single test file
pnpm test -- -t "name of test"             # Run tests matching a name
pnpm test:e2e            # Playwright: builds, then tests the production build

pnpm db:seed             # Seed DB (tsx prisma/seed.ts)
pnpm db:push             # prisma db push (no migration)
pnpm db:reset            # prisma migrate reset --force (drops + reseeds)
pnpm db:studio           # Prisma Studio
```

After changing `prisma/schema.prisma`, run `npx prisma migrate dev --name <desc>` then `npx prisma generate`. The build runs `prisma generate` automatically via the `build` and `postinstall` scripts.

## Architecture

### Multi-vendor isolation (the core architectural concern)

Vendor scope is resolved per-request and threaded through almost every data access path. Every vendor-scoped model (`User`, `MenuCategory`, `MenuItem`, `Package`, `Order`, `Cart`) carries a `vendorId` FK to `Vendor`, with uniqueness constraints scoped per vendor (e.g. `@@unique([vendorId, email])`).

Request flow:

1. **`middleware.ts`** runs on all non-static routes. It parses the hostname, extracts the subdomain (or `default` for `localhost`), and injects `x-vendor-subdomain` + `x-vendor-hostname` request headers.
2. **`src/lib/vendor.ts`** — pure resolution helpers: `extractSubdomain`, `getVendorBySubdomain`, `getVendorByDomain`, `getVendorFromHostname` (custom domain first, then subdomain).
3. **`src/lib/vendor-access.ts`** — the single access table: `vendorAccess(vendor)` / `canServe(vendor, surface)` decide whether a vendor may be served on the `storefront` or `admin` surface. Every status check goes through here; do not re-derive one. **`src/lib/vendor-status.ts`** is the companion table of legal status _transitions_.
4. **`src/lib/request-context.ts`** — **`withVendor()`**, the chokepoint for route handlers.
5. **`src/lib/db-scoped.ts`** — **`forVendor(vendorId)`**, a Prisma client bound to one vendor.
6. **`src/lib/vendor-context.ts`** — `getCurrentVendor(surface)` / `getCurrentVendorId(surface)` for Server Components, reading the middleware headers via `next/headers`. Both default to the `storefront` surface.
7. **`src/hooks/use-vendor.ts`** + **`src/components/vendor/`** — client-side branding (colors/logo) via `/api/vendor/current`; `VendorProvider` is mounted in `src/app/layout.tsx`.

### The design system

**One rule governs colour.** Neutrals carry structure (surfaces, borders, text);
the **vendor's brand carries action** (primary button, active nav item,
add-to-cart, focus ring); **status carries meaning** and is fixed
platform-wide. Everything lives in `src/app/globals.css`.

- **`src/lib/brand.ts` is the only place a hex becomes tokens.** Pure — no db,
  no `next/*` — so the server renders the values and the client reads the same
  ones back. `brandTokens(vendor)` yields `--brand`, `--brand-ink`,
  `--brand-hover`, `--brand-subtle`, `--brand-muted`, `--brand-border`,
  `--brand-ring`. `brandInk()` **measures contrast both ways and returns the
  better one** — a lightness threshold picks white on the platform's own
  default orange, which is 2.8:1 and fails. Every value is sanitised: these
  strings land in a `style` attribute, so anything that is not a plain hex is
  refused and the default used.
- **The root layout paints `<html style={brandStyle(brandVendor)}>`**, so the
  brand is in the first byte of HTML. It used to be assigned by a `useEffect`
  after `/api/vendor/current` answered — into variables no stylesheet read.
- **`--primary` resolves to `--brand`.** That one line is what makes every
  `bg-primary` belong to the restaurant being served.
- **Tailwind's `gray-*` ramp is re-pointed** onto the warm neutrals in
  `@theme`, so the ~1800 existing `text-gray-500`-style literals resolve to the
  system without editing the components holding them. `slate-*` is deliberately
  untouched — it is the platform console's own palette.
- **Status never relies on colour alone.** `src/components/ui/status.tsx`
  (`StatusPill` / `StatusLabel` / `StatusDot`) always pairs a silhouette and a
  word with the colour: active `#0f7a3d` and suspended `#b3261e` measure ΔE 4.1
  under deuteranopia, so the dots alone are the same dot to a red-green
  colourblind reader.
- **Charts are never brand-tinted** (`--chart-1` is a neutral ink). A chart
  that repaints per vendor makes "was this week good" a different question on
  every storefront.
- Controls are **44px and tighten to 36px from `md`** — a phone behind a
  service counter is where the admin is actually used.
- **There is no dark theme.** Its tokens were removed because nothing ever set
  `.dark`. Do not write `dark:` classes.

### Public vendor vs. full vendor

`PublicVendor` (in `src/types`) is what may cross into the browser on a public
page — exactly what `GET /api/vendor/current` serves and what
`publicBranding()` produces for the root layout to seed into `VendorProvider`.
It carries **no `plan`, no `status`, nothing billing**.

Typing that payload as a full `Vendor` silently disabled three things at once:
`useVendorFeature().plan` fell through to `'STARTER'` for every vendor,
`canUseFeature()` compared an undefined status and returned false for
everybody, and `StorefrontNotice` handed `vendorAccess()` a record with no
status so the arrears banner could never render. Anything needing plan or
status is an admin surface: use `useVendorPlan()` (`/api/admin/vendor`,
capability-gated), or decide on the server, as the notice now does.

### Storefront content: the vendor's, or nothing

Every public page renders the vendor's own data or omits the section. No page
may assert a fact on a vendor's behalf. This was not a style rule until
recently — the storefront shipped one restaurant's identity to all of them:

- three **invented testimonials** with names and cities, on every home page;
- three **meal packages with invented prices** linking to the real `/packages`;
- **"1k+ Happy Eaters"**, a "Top Rated" badge painted on `index === 0`, and a
  "Popular Dishes" heading over a `limit: 3` query;
- a contact page giving **+1 (555) 123-4567** and `hello@chefskitchen.ca`;
- an about page claiming **"15+ Years Experience"** for everyone;
- `/menu`, `/packages` and `/contact` metadata naming one restaurant and one
  city.

Rules that follow from it:

- **Prose comes from a field a vendor can edit.** `settings.story` (About),
  `headline` / `tagline` (home). All optional; the page renders less when they
  are blank and never a substitute.
- **Facts come from the record.** `businessPhone`, `businessEmail`,
  `settings.address`, `settings.openingHours`, `settings.servesCuisine`.
  `src/lib/opening-hours.ts` parses the schema.org strings and returns nothing
  when nothing is stored. It derives **no "open now"** — `Vendor` has no
  timezone, so the only available answer would be the reader's.
- **Page metadata uses `generateVendorMetadata()`**, never `@/lib/metadata`
  with literal copy.
- A section with no data **is not rendered**. An unfinished store must read as
  unfinished, never as somebody else.

`/contact` mounts `ContactForm`, which posts to `POST /api/contact` and stores
an `Inquiry`. The page previously rendered its own `<form>` with no handler, so
"we'll get back to you within 24 hours" sat above a control that discarded the
message — while the working component and endpoint both already existed.

### Roles and capabilities

Four roles (`UserRole`): `CUSTOMER`, `VENDOR_STAFF`, `VENDOR_OWNER`, `PLATFORM_ADMIN`.

**Routes are gated on a capability, not a role.** `src/lib/permissions.ts` holds the one table mapping role → capabilities (`orders:write`, `menu:write`, `menu:availability`, `staff:manage`, `settings:write`, `billing:manage`, …). Moving a permission between roles is an edit there and nowhere else. Never write `user.role !== 'VENDOR_OWNER'` in a handler — that pattern is exactly what previously locked the platform admin out of three endpoints.

`VENDOR_STAFF` is the day-to-day floor role: orders, and `menu:availability` (marking a dish sold out) but not `menu:write` (renaming or repricing it). Where one route serves both — `PATCH /api/admin/menu/items/[id]` — it is gated on the lesser capability and refuses the fields the caller may not touch, using `ctx.can('menu:write')`.

**Route handlers use `withVendor`, and take their Prisma client from the context.** It resolves the vendor, applies the access table, authenticates, checks the capability, and hands back a client already bound to the vendor — so a `where` clause cannot forget the scope:

```ts
export const GET = withVendor(
  { capability: 'menu:read' },
  async (request, { db }) => {
    const items = await db.menuItem.findMany(); // already vendor-scoped
    return NextResponse.json({ items });
  }
);
```

- Options: `capability` (one or several — **prefer this**), `role` (identity rather than permission; higher roles satisfy lower), `auth` (`'required' | 'optional' | 'none'`), `surface` (defaults to `admin` when a capability or privileged role is required, `storefront` otherwise).
- Dynamic routes pass the params type: `withVendor<{ params: Promise<{ id: string }> }>({ capability: 'menu:write' }, async (request, { db }, { params }) => …)`.
- The context also carries `vendor`, `user`, `actor` (ready for `recordAudit`), `can(capability)` and `capabilities`. Declaring a `capability`, a `role`, or `auth: 'required'` narrows `user` to non-null.

In a public Server Component, call `forVendor(vendorId)` directly after `getCurrentVendorId()`.

**A page under `/admin` that reads data uses `adminPage(capability)`** (`src/lib/admin-page.ts`), which is `withVendor` for pages. Middleware only checks that the visitor has _some_ restaurant's admin role, not this one's. `isolation.test.ts` fails if such a page imports the database itself.

**Do not write `where: { vendorId }` by hand on a scoped client** — the extension adds it, and naming a _different_ vendor throws `VendorScopeError` rather than being silently overridden. Two things it deliberately does not scope, both documented in `db-scoped.ts`: nested relation filters (reach the scope through the parent, e.g. `where: { order: { vendorId: vendor.id } }` on `OrderItem`) and raw SQL. It also cannot scope a table with no `vendorId` (`Address`, `CartItem`, `OrderItem`, `PackageItem`, customizations): reach those through a parent that has one, and check any id a request names, as `src/lib/package-dishes.ts` does. Creates still pass `vendorId: vendor.id` explicitly because Prisma's generated input types require it; the extension verifies it matches.

Cross-vendor work uses the unscoped `db` from `@/lib/db` explicitly, which is what makes it visible in review. `PLATFORM_ADMIN` is the platform-level role that manages all vendors (see `src/app/platform/`, `src/app/api/platform/`, `src/app/api/admin/vendors/`); those endpoints stay on `requirePlatformAdmin` + unscoped `db`.

### The vendor admin shell

- `src/components/admin/admin-nav.ts` is the one list of destinations, shared
  by the desktop sidebar and `AdminMobileNav`. Each names the capability it
  needs — presentation only, the server re-checks.
- **`AdminMobileNav` is the navigation under `md`.** There was none: the
  sidebar is `hidden md:flex` with nothing behind it, so on a phone the admin
  had no way to reach another page.
- **Sign out goes through `useAdminSignOut()`**, which calls
  `POST /api/auth/logout` and clears the store. The old button cleared a
  cookie named `admin-token` — which does not exist; the session is
  `auth-token` and is `httpOnly` — then redirected to the login page of a
  session that was still open.
- `AdminIdentity` renders the vendor's own name and mark. The shell used to
  say "Mina's Kitchen" with the initials "AE" to every vendor on the platform.
- **`hasStorefrontChrome()`** (`src/components/navigation/chrome.ts`) is the
  single rule for nav/footer/cart. Three copies of it each checked only
  `/admin`, so `/platform` rendered a diner's navbar and a shopping cart on top
  of the operator console.

### Admin list filters

`src/lib/order-filters.ts` builds the `where` for the admin order list **and**
the CSV export, so a download cannot disagree with the screen it was taken
from. It carries no `vendorId`: callers run on a client already bound to one
vendor by `withVendor`, and naming it again throws `VendorScopeError`.

The filter controls live inside `OrdersTable`, which owns the query. They were
previously rendered by the page above it with no state and no handlers, while
the component passed `search: ''` and `status: undefined` regardless — the API
had implemented all three filters since it was written. Keep a control and the
request it narrows in the same component.

`src/lib/user-filters.ts` does the same for `/admin/customers`. Two questions,
kept apart: whether an account may sign in is **`User.disabledAt`**; whether the
person confirmed their address is `emailVerifiedAt`. `User.isVerified` is the
old on/off switch and nothing reads it: it is false for everyone who registered.

**A disabled account is refused at sign-in and on every request** (`getAuthUser`,
support sessions included). `AuthProvider` re-checks the session on each
navigation, so someone disabled while signed in is out at their next click.

**Platform operators are not a restaurant's to manage.** Every account belongs to
a restaurant, so theirs does too. Any restaurant endpoint that finds a user by
id, or lists them, spreads `RESTAURANT_ACCOUNTS`
(`src/lib/restaurant-accounts.ts`) into its `where`.

`GET /api/admin/orders/export` and `/api/admin/users/export` return CSV via
`src/lib/csv.ts`, which quotes per RFC 4180 and **defuses spreadsheet
formulas**: customers type their own names, and a cell beginning `=`, `+`, `-`
or `@` is executable content in the owner's Excel. Both write an audit row —
they are bulk reads of names, emails and phone numbers.

### Audit log

`src/lib/audit.ts` — `recordAudit({ action, actor, target, vendor, before, after, request })` writes one append-only row. Every privileged action must write one: vendor lifecycle, plan and status changes, staff/user changes, order status and payment changes. Use an `AuditAction` constant rather than a string literal, and `changedFields(before, after)` so the entry records only what moved. It never throws, redacts secret-looking keys, and holds no foreign keys — the log has to outlive the records it describes.

### Auth

JWT-based, in `src/lib/auth.ts`, using `jose` (Edge-compatible) for verification. Token comes from the `auth-token` cookie or `Authorization: Bearer` header. Wrap route handlers with:

- `withVendor(options, handler)` — **the default for anything vendor-scoped** (see above).
- `requirePlatformAdmin(handler)` — `PLATFORM_ADMIN` only, for cross-vendor platform endpoints that must not be bound to one vendor.
- `requireAdmin` remains on the two upload routes and `menu/test-data`. It skips the read-only rule for support sessions, so do not add to them.

Auth is **vendor-bound**: the JWT carries `vendorId`, and `getAuthUser` rejects a token presented against a different vendor — and against a vendor closed on that role's surface, so suspension is enforced on every path into the app rather than only the ones that asked for a vendor id. `PLATFORM_ADMIN` is exempt (operates across vendors). `getJwtSecret()` throws if `JWT_SECRET` is missing/<32 chars — there is no insecure fallback. `AuthUser.role` is Prisma's `UserRole`, deliberately not a hand-written union — the two drifted apart the moment a fourth role was added.

### Vendor lifecycle and onboarding

`VendorStatus` is a state machine: `PENDING_VERIFICATION → TRIALING → ACTIVE ⇄ PAST_DUE → SUSPENDED → CANCELLED`. Two tables govern it and nothing else may:

- **`vendor-access.ts`** — may this vendor be served, on which surface. `CANCELLED` closes both; everything else keeps the vendor's own admin open, because the way out of a suspension, a lapsed trial or an unpaid invoice is a page inside it.
- **`vendor-status.ts`** — `assertTransition(from, to)`. `CANCELLED` is terminal; a suspension can be lifted. The platform admin's `PATCH /api/admin/vendors/[id]` enforces it and answers 409 with the legal moves.

**`Vendor.publishedAt` gates the storefront independently of status.** A verified vendor inside its trial is commercially fine but has nothing to sell until it has a menu, and a half-built store must never be publicly reachable. `src/lib/vendor-publishing.ts` (`publishIfReady`) is the only thing that sets it — called after email verification and after a menu item is created, since either can be the event that completes the pair. Publishing is one-way and idempotent (a conditional `updateMany` on `publishedAt: null`, so two concurrent requests cannot both publish).

**Onboarding**: `POST /api/vendors/signup` (public, unscoped — it _creates_ a vendor, the one legitimate use of the raw `db` outside the platform plane) → emailed token → `/auth/verify-email` starts the trial and signs the owner in → `/admin/onboarding` is a checklist over the real admin pages, deriving each item from actual data rather than a flag. `src/lib/secure-tokens.ts` holds the token primitives shared with staff invitations: 256-bit random, SHA-256 hashed at rest, never logged.

Email verification (`src/lib/email-verification.ts`) is also wired into `/api/auth/register`, which had promised "Please verify your email" and sent nothing since it was written.

### Plans and limits

`src/lib/plans.ts` is the one plan table — limits and features per `VendorPlan`. It is **pure** (no db, no `next/*`) so the server enforces from it and the client presents from it; the feature map used to be a literal inside a React hook, which meant the only thing between a STARTER vendor and the ENTERPRISE feature set was the browser not rendering a button.

- **Enforce on the write path**: `await assertWithinPlan(vendor, 'menuItems')` before the write, in `src/lib/plan-limits.ts`. It throws `PlanLimitError`, which `withVendor` turns into a **402** carrying `{ resource, limit, current, plan, upgradeTo }` — enough for the UI to name the limit and where to go. A handler with a catch-all must rethrow `PlanLimitError` first, or the catch-all swallows it into a 500.
- **Per-vendor overrides** in `Vendor.settings` (`maxMenuItems`, `maxOrders`, `maxPackages`, `maxStaff`) beat the plan default; an explicit `null` means unlimited. These keys already existed and were read by nothing.
- **Counting**: menu items, packages and staff are counted from the source — small, bounded, indexed, and a cached number that drifts would lock a paying vendor out. Only `ordersPerMonth` uses `UsageCounter`, because that one grows without bound. Its increment happens **inside the order transaction** (`recordUsage(tx, …)`), so a rolled-back checkout cannot spend the allowance. `pnpm usage:recompute [vendorId]` repairs drift.
- The client gate (`useVendorFeature`, `FeatureGate`) stays, but only as presentation. Nothing about it is a control.

### Three hosts

The product is three planes on three hosts, and they never share a URL space:

| Host                                    | Serves                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `PLATFORM_MARKETING_HOST` (the apex)    | The pitch. `/` is `/for-restaurants`, plus `/signup` and `/contact`. **No restaurant.** |
| `<subdomain>.<apex>` or a custom domain | One vendor's storefront and their `/admin`                                              |
| `PLATFORM_ADMIN_HOST`                   | The operator console, `/platform/*`                                                     |

`src/lib/platform-host.ts` is the boundary for all three and is Edge-safe.

**`PLATFORM_MARKETING_HOST` unset leaves everything as it was** — the apex
keeps resolving the `default` vendor, so an existing deployment is unaffected
until it opts in. Set it and the flagship restaurant becomes an ordinary vendor
on its own subdomain. `www.localhost` is accepted in development so the split
can be exercised without taking `localhost` away from storefront work.

On the marketing host middleware sets `x-platform-marketing`, and
`getCurrentVendor()` / `getBrandVendor()` answer **null** — otherwise the apex
would quietly wear the flagship restaurant's name, colours and structured data
while selling the platform. The chrome swaps too: `MarketingNav` /
`MarketingFooter` instead of a diner's navbar, footer and cart.

**No sign-in is offered there.** Auth is vendor-bound, so a session minted on
the platform's host is refused on a restaurant's; owners sign in at their own
address. For the same reason `/auth/verify-email` is not served there, and
`POST /api/vendors/signup` builds its verification link from
`vendorStorefrontUrl(vendor)` — the new vendor's host, not the host the form
was served from.

### The platform plane

The operator and the vendors are **separate hosts**, not separate sections. `PLATFORM_ADMIN_HOST` (e.g. `admin.minakitchen.ca`; `admin.localhost` in dev) serves `/platform/*` and `/api/platform/*` and nothing else; on a vendor host those paths 404 whoever holds the session. `src/lib/platform-host.ts` is the boundary and is Edge-safe. Unset in production means the platform plane is unreachable — the safe way to be misconfigured.

**Signing in there admits `PLATFORM_ADMIN` accounts only**, looked up by email
across every restaurant, and anyone else is answered as if the account did not
exist. It is the same `/api/auth/login`, which decides by host. No restaurant
resolves on this host (`resolveRequestVendor` and `getCurrentVendor` answer
null), so a restaurant's session is worth nothing here. Create an operator with
`pnpm platform-admin:create`; nothing over HTTP can.

Cross-vendor endpoints stay on `requirePlatformAdmin` + the unscoped `db`. There are deliberately **no links** between the planes; a relative href would 404 and a cross-host one would put them back in one navigation.

- **Custom domains** (`src/lib/domains.ts`, `DomainVerification`): claim → TXT record → verify → _platform_ activates. `Vendor.customDomain` — what middleware resolves — is only ever written by activation, which **re-checks DNS immediately beforehand**. Before this, the field was free text, so a vendor could claim a domain they did not own.
- **Impersonation** (`src/lib/impersonation.ts`): a separate 30-minute cookie, never replacing the admin's own session. `getAuthUser` resolves the vendor's user so ordinary handlers need no special case, but carries the real actor — so every audit row names the platform admin, not the vendor. **Read-only unless `write: true` was asked for**; `withVendor` blocks unsafe methods otherwise. A reason is required and recorded.
  - **Cross-host hand-off.** The console and the vendor's storefront are different hosts, so a cookie set on `admin.` never reaches the store. `POST /api/platform/impersonate` sets no cookie: it returns a link to `GET /api/impersonate/accept` on the _vendor's_ host carrying a **60-second, single-purpose ticket**, which that host exchanges for the real session cookie. Tokens carry a `purpose` claim (`handoff` | `session`) checked on every read, so a ticket cannot be used as a cookie and a stolen cookie cannot be replayed as a link. The accept route also re-checks that the host it is running on is the vendor the ticket names.
- **Cross-vendor metrics** on `/platform` (`PlatformMetrics`): stat tiles and labelled rows, not charts — there is no time series, and the status breakdown's colours only ever reinforce a label that is already there. Revenue is grouped **by currency**, never summed across them.
- **Audit viewer** at `/platform/audit`. The log has been written to since Phase 1; a record nobody can read answers no questions.

### Billing

Provider-agnostic by construction. `src/lib/billing/provider.ts` is the seam; `paystack.ts` implements it over plain REST (no SDK — Paystack is JSON over HTTPS with an HMAC-signed webhook, and a dependency there would only add supply-chain surface to the part that moves money). `fake.ts` implements the same contract, so the whole pipeline is tested end to end without an account, a key or a network.

- **The provider is the authority on money.** Amounts, currencies and outcomes are read back from it, never computed here. Amounts are integers in **minor units** (kobo, pesewas) everywhere — `Invoice.amount` included.
- **`handleWebhook`** (`service.ts`) is the pipeline: verify signature → deduplicate → attribute → apply. Deduplication is a unique index on a SHA-256 of the raw body, because providers retry and a re-processed "payment failed" can suspend a vendor who has since paid. A `charge.success` is **confirmed against the API** before it grants anything.
- **Response codes decide retries.** Duplicates and events about unknown vendors answer `200`; only genuine server-side failures answer `500`. Asking a provider to retry something unprocessable is a queue that never drains.
- **Transitions go through `vendor-status.ts`.** An illegal move is logged and dropped, never forced.
- **A failed payment starts a grace period, it does not close the store** — `PAST_DUE` keeps serving with a banner. `pnpm billing:sweep` (cron, hourly) is what applies the changes a passing date causes: lapsed trials, expired grace, cancellations reaching their date. It only ever **suspends**, never cancels: cancellation is terminal and closes the vendor's own admin, which no automated process should do.
- The webhook route is deliberately outside `withVendor` — the caller is Paystack, not a browser on a vendor host. The signature is the credential; the vendor is attributed from checkout metadata.

See `DEPLOYMENT.md` for the webhook URL, plan codes and the required cron.

### Parts that are switched off

Packages, subscriptions and custom domains are built but not ready to offer.
`src/lib/launch.ts` holds one switch for each (`ENABLE_PACKAGES`,
`ENABLE_SUBSCRIPTIONS`, `ENABLE_CUSTOM_DOMAINS`), off unless exactly `true`.
Off means it does not exist:

- **APIs** answer 404 in `middleware.ts`, from the table in `launch.ts`.
- **Pages** answer 404 from a `layout.tsx` that exports `launchLayout(feature)`.
- **Links and wording** go through `isLaunched()` on the server and
  `useLaunched()` in the browser. Admin destinations use `launch` in
  `admin-nav.ts`.

`launch.test.ts` finds these pages and APIs on disk, so a new one fails until it
is covered. `e2e/launch.spec.ts` looks for leftover links, and runs the same
build a second time with everything switched on. A handler called directly in a
Jest test skips middleware, so it answers as if switched on.

This is one switch for the whole platform. What a plan includes is `plans.ts`.

### Vendor self-service

- **`/admin/settings`** + `GET|PATCH /api/admin/vendor` — a vendor edits its own branding, business details and opening hours, without a platform admin. The schema is an **allowlist**: `subdomain`, `customDomain`, `plan`, `status`, `billingCycle` and `trialEndsAt` are not in it, because a vendor that could set its own status could un-suspend itself. The `settings` JSON blob is merged, never replaced — it also holds plan limits and feature flags this endpoint knows nothing about.
- **Subdomain rules** live in `src/lib/subdomain.ts` — reserved words, format, suggestion — shared by signup and the platform admin. It is deliberately free of any DB import (the signup form imports it in the browser; `@/lib/db` there drags `pg` in and fails the build). The database check is `src/lib/subdomain-availability.ts`.
- **Staff invitations** (`src/lib/invitations.ts`, `/api/admin/staff/invitations`, `/auth/accept-invitation`) — the vendor names an address and a role; the invitee proves they own it and sets their own password. Tokens are stored as a SHA-256 hash, never in the clear, and re-inviting replaces the row so an address never has two live tokens. Accepting when an account already exists **promotes** it and leaves the password untouched — otherwise "invite a colleague" would be an account-takeover path. `POST /api/admin/users` now creates diners only.

### Money

`Vendor.currency` (ISO 4217) is what the **storefront** sells in — menu prices,
package prices, order totals. Deliberately distinct from `Invoice.currency`,
which is what the platform charged that vendor for their own subscription: a
Lagos restaurant sells in NGN and may be billed in USD.

`src/lib/money.ts` is the only formatter. Pure — no db, no React — so a Server
Component and the client component that hydrates it produce the same string; a
price that changes on hydration is a price the customer has seen twice.

- **Server:** `formatMoney(amount, vendor?.currency)`.
- **Client:** `useCurrency().format(amount)`, which reads the currency off the
  vendor context (seeded server-side, so it is right in the first paint).
- `amount` is **major units** — a `Decimal(10,2)` read out as a number. Billing
  is integers in minor units and is formatted by the billing panel.
- **`Order.currency` is a snapshot**, captured at checkout, like
  `Invoice.planAtIssue`. Render a past order with `formatIn(amount,
order.currency)`, never the vendor's current one — otherwise a vendor
  switching currency reprices every receipt in every customer's history.
- The currency is the vendor's; the **formatting convention is the reader's**,
  so no locale is passed.

What this replaced: one `Intl.NumberFormat('en-CA', { currency: 'CAD' })` called
from thirteen files, plus `` `$${n.toFixed(2)}` `` typed by hand in twenty more
— some with `aria-label`s that read amounts out as "dollars". On a platform
billing through Paystack, every West African storefront priced in Canadian
dollars.

**Changing a vendor's currency relabels every price without converting any of
them.** So it is chosen at signup and can afterwards only be changed by a
platform admin (`/api/admin/vendors/[id]`); it is deliberately absent from the
vendor's own settings allowlist, for the same reason `plan` and `status` are.

### Database access

- `src/lib/db.ts` exports a singleton `db` (PrismaClient) using the `@prisma/adapter-pg` driver adapter over a `pg` Pool. Always import `{ db }` from `@/lib/db`; do not instantiate PrismaClient elsewhere.
- Postgres provider. Some fields are JSON-encoded **strings** in the DB and parsed in app code (e.g. `Vendor.settings`, `MenuItem.tags`, `Package.features`) — `allergens` is a real `String[]`. Be careful which is which when reading/writing.
- Money columns are `Decimal(10,2)`. `db.ts` patches `Prisma.Decimal.toJSON` to emit a **number**, so API responses stay numeric — but in server-side arithmetic a Decimal read from the DB must be wrapped with `Number(...)` (it is not a JS number), and Decimal values must be converted before crossing the server→client component boundary.

### Data layer on the client

State and server-cache are split:

- **TanStack Query** is the source of truth for server data. Hooks live in `src/hooks/queries/` (reads) and `src/hooks/mutations/` (writes); query key factories in `src/lib/query-keys.ts`; client config in `src/lib/query-client.ts` and `src/components/providers/query-provider.tsx`.
- **Zustand** stores in `src/stores/` hold UI/client state: `cart-store.ts` (persisted, with server sync), `user-store.ts`, `admin-store.ts`, `subscription-store.ts`.
- **Name the contents, not the envelope**: `apiGet<Order>`, never `apiGet<APIResponse<Order>>`. The client already returns `response.data`, and a second `.data` told customers that saved orders had failed. Routes answer with `sendData<Order>(order)` from `src/lib/api-response.ts`, which checks the record against the same type the hook reads.
- **Enums come from Prisma** (`OrderStatus`, `DeliveryType`, `ItemStatus`), uppercase, in the API and the browser alike. Whether a dish can be ordered is `isOrderable()` / `orderableDishes()` in `src/lib/menu-status.ts`; do not compare statuses yourself. `OrderItem.customizations` is JSON text: read it with `describeCustomizations()`.
- **An order is a record, not a set of links.** `Order.deliveryAddress` is the order's own copy (`OrderAddress`); `savedAddress` is the address-book entry, which the customer may edit or delete, so never show it. Dish names come from `orderedDishName(item)` in `src/lib/order-items.ts`, never `item.menuItem.name`.
- **A checkout sends one `checkoutKey` with every attempt**, unique per customer, so a retry returns the first order (`alreadyPlaced`) instead of making another.
- **A guest cart is merged once, at sign-in.** `cart-storage-guest` in localStorage is the signal: `loadServerCart()` takes it, sends it and leaves no copy. On every other load the server's cart is used as it is.
- The cart is the trickiest piece: `cart-store` persists to localStorage and syncs to the server for authenticated users (`use-cart-sync.ts`, `/api/cart`).

### Routing layout

`src/app/` (App Router). Public storefront routes (`/menu`, `/packages`, `/checkout`, etc.), customer auth under `/auth`, admin dashboard under `/admin`, the operator console under `/platform`, and API routes under `/app/api/**` (`route.ts` handlers). Branding/metadata is vendor-aware (`src/lib/vendor-metadata.ts`).

### Validation

Request bodies are validated with **Zod** schemas defined inline in route files (and shared ones in `src/lib/validations.ts`). Follow the existing pattern: define the schema, `parse`, then build the vendor-scoped Prisma query.

## Conventions

- Path alias `@/*` → `./src/*`.
- React Compiler is enabled (`reactCompiler: true` in `next.config.ts`).
- Testing: Jest + React Testing Library (jsdom). Tests live in `__tests__/` dirs or `*.test.ts(x)`. `jest.setup.js` mocks the router and polyfills `fetch`/`TextEncoder`; `@/` is mapped in `jest.config.js`. Focused auth/vendor tests live in `src/lib/__tests__/`. (`fast-check` is a dependency but not currently used.)
- `prisma/seed.ts` is excluded from `tsconfig` and run via `tsx`.
- `src/app/api/__tests__/isolation.test.ts` asks every `[id]` endpoint for
  another restaurant's record. It reads the routes from disk, so a new one fails
  the suite until it is added to `ENDPOINTS`.
- Browser tests live in `e2e/` and run against `next start`, never `next dev`:
  development hid dish pages that answered 500 once built. They use the Jest
  test database, two restaurants (`e2e/stores.ts`), and an environment with
  every value from your `.env` files blanked. First run needs
  `pnpm exec playwright install chromium`.

## Reference docs

Deeper design notes live in `docs/` (multi-vendor implementation, branding system, super-admin dashboard) and `.kiro/specs/` (original feature specs). `DEPLOYMENT.md` covers Vercel deployment; required env vars are in `.env.example` (`DATABASE_URL`, `JWT_SECRET`, etc.).
