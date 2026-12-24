# Mina Kitchen: overview

Phase 1 of the production-readiness review. Reviewed at commit `0a27848` on branch `multi-vendors`, on 2026-12-24.

**Labels.** CONFIRMED means I reproduced it or traced it in the code. SUSPECTED means I have a reason to believe it but have not proved it, and I say what would.

This file describes the system. The full issue list comes in Phase 2. Problems appear here only where they change how a flow really behaves.

## 1. Summary

- Mina Kitchen started as one restaurant's ordering site and is now a **multi-vendor, white-label ordering platform**. Each restaurant gets its own storefront and admin on its own hostname, and pays the platform a subscription.
- It installs, migrates, lints, passes its tests and builds. The one failing step is the type-check of the test files, which CI also runs.
- **The built app does not work end to end.** The customer checkout, the dish and package pages, the vendor's order screen and the platform admin login all fail in a production build, while all 803 active tests pass.
- The server side is in better shape than the client. Pricing, vendor scoping, webhooks and rate limiting are mostly deliberate and well guarded. Most of the breakage I saw is where the browser code and the API disagree.

## 2. Purpose and users

**Your direction, confirmed on 2026-12-24.** The original Canadian client did not go ahead. The goal is now an open platform where any food business can sign up and get its own storefront and admin. The `main` branch is deployed on Vercel with a Neon database as a test, and is not live. Leftover Mina Kitchen branding and Canada-only rules are therefore defects, not features.

| User               | What they do                                                                                         | Where                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Diner (`CUSTOMER`) | Browse a menu, order for pickup or delivery, pay the restaurant directly, subscribe to meal packages | Vendor storefront                                   |
| `VENDOR_STAFF`     | Handle orders and menu, within a capability table                                                    | `/admin` on the vendor host                         |
| `VENDOR_OWNER`     | Everything staff do, plus settings, staff, customers and billing                                     | `/admin` on the vendor host                         |
| `PLATFORM_ADMIN`   | Manage vendors, domains, audit log and support sessions                                              | `/platform` on the platform host                    |
| Prospective vendor | Sign up for a 14-day trial                                                                           | `/for-restaurants`, `/signup` on the marketing host |

The platform earns only from vendor subscriptions. It takes no commission and does not process diners' payments; staff record those by hand on the order.

## 3. Stack and versions

| Area            | What is used                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Framework       | Next.js 16.1.1 (App Router, React Compiler), React 19.2.3                                                |
| Language        | TypeScript 5.9.3                                                                                         |
| Data            | PostgreSQL, Prisma 7.2.0 with the `pg` adapter                                                           |
| Client state    | TanStack Query 5, Zustand 5                                                                              |
| UI              | Tailwind 4, Radix primitives, react-hook-form                                                            |
| Validation      | Zod 4                                                                                                    |
| Auth            | Own implementation: JWT (HS256, `jose`) in the httpOnly `auth-token` cookie for 24 hours; bcrypt cost 12 |
| Tests           | Jest 30 with jsdom, against a real Postgres                                                              |
| Package manager | pnpm. I used Node 24.15.0 and pnpm 11.24.0; CI asks for Node 22                                          |

Size: 70 API route files, 43 pages, 22 models, 25 migrations, 61 test files, 79 commits. Commits came in bursts (January, June and September 2026), and the last one is dated 2026-09-14. `multi-vendors` is 39 commits ahead of `origin/main` and 3 behind.

## 4. Architecture

One Next.js app serves three sites. The hostname decides which.

```mermaid
flowchart TB
    diner[Diner]
    staff[Vendor staff or owner]
    lead[Prospective vendor]
    ops[Platform admin]

    subgraph app[Next.js app]
        mw[middleware.ts<br/>picks the site from the hostname<br/>and guards /admin and /platform]
        market[Marketing site<br/>/for-restaurants, /signup]
        store[Storefront<br/>menu, cart, checkout]
        admin[Vendor admin<br/>/admin]
        platform[Platform console<br/>/platform]
        api[API routes]
        wv[withVendor<br/>vendor, status and capability checks]
        scoped[forVendor<br/>Prisma client limited to one vendor]
    end

    pg[(PostgreSQL)]
    redis[(Upstash Redis<br/>rate limits)]
    blob[Vercel Blob<br/>images]
    resend[Resend<br/>email]
    paystack[Paystack<br/>vendor billing]
    sentry[Sentry<br/>errors]
    cron[External scheduler<br/>not configured]

    diner --> mw
    staff --> mw
    lead --> mw
    ops --> mw
    mw --> market
    mw --> store
    mw --> admin
    mw --> platform
    market --> api
    store --> api
    admin --> api
    platform --> api
    api --> wv
    wv --> scoped
    scoped --> pg
    api --> redis
    api --> blob
    api --> resend
    api --> paystack
    paystack -->|webhook| api
    cron -.->|billing sweep| api
    app --> sentry
```

**How a request finds its vendor.** Middleware passes the hostname on, and `src/lib/vendor.ts` looks it up, first as a custom domain and then as a subdomain. Hosts with one or two labels fall back to the `default` vendor, which is Mina Kitchen (`src/lib/vendor.ts:38-52`).

**What protects one vendor from another.** 44 of the 70 API route files go through `withVendor()`, which loads the vendor, checks its status and the user's capability, and hands the route a Prisma client that adds `vendorId` to every query. Platform routes use `requirePlatformAdmin`. Another 19, mostly sign-in, webhook-style and older routes, do their own checks. One of those, `src/app/api/orders/route.ts`, is where isolation fails (section 6).

**Vendor lifecycle.** `PENDING_VERIFICATION → TRIALING → ACTIVE ⇄ PAST_DUE → SUSPENDED → CANCELLED`. A storefront also needs `publishedAt`, which is set when the owner has confirmed their email and the menu has at least one item.

## 5. Data model

Defined in `prisma/schema.prisma` (877 lines). `Vendor` is the root, and nearly everything carries a `vendorId`.

| Group               | Models                                                             | Worth knowing                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tenant              | `Vendor`, `DomainVerification`, `UsageCounter`                     | Subdomain and custom domain are globally unique. Usage counters back the plan limits                                                                                         |
| People              | `User`, `Address`, `VendorInvitation`, `EmailVerificationToken`    | Email is unique **per vendor**, so one person has a separate account at each restaurant. A platform admin also has to belong to a vendor                                     |
| Menu                | `MenuCategory`, `MenuItem`, `Customization`, `CustomizationOption` | Slugs are unique per vendor and do not change on rename                                                                                                                      |
| Packages            | `Package`, `PackageItem`, `Subscription`                           | Subscriptions store a next delivery date, but nothing acts on it (section 6)                                                                                                 |
| Ordering            | `Cart`, `CartItem`, `Order`, `OrderItem`                           | One cart per user. Prices are recalculated on the server. An order links to the customer's saved address instead of copying it (ISS-14). Order numbers are unique per vendor |
| Billing             | `Invoice`, `BillingEvent`                                          | Amounts are in minor units. `BillingEvent.eventKey` makes webhooks idempotent                                                                                                |
| Contact and history | `Inquiry`, `AuditLog`                                              | The audit log deliberately has no foreign key to `Vendor`, so it outlives a deleted vendor                                                                                   |

Deleting a vendor cascades to its users, menu, orders and invoices.

## 6. Main flows, as they behave today

I ran these against a **production build** with a throwaway database, using a browser, direct API calls, or both. "Broken" means the user cannot complete the task or is told something false.

| Flow                                 | Result                                                   |
| ------------------------------------ | -------------------------------------------------------- |
| Browse the menu list                 | Works                                                    |
| Open a dish or package page          | **Broken** (500)                                         |
| Keep a cart while signed in          | **Broken** (quantities double)                           |
| Place an order                       | **Broken** (saved, but reported as failed)               |
| See the order confirmation           | **Broken** (error page)                                  |
| See past orders                      | Works                                                    |
| Buy a meal package                   | **Broken** (page fails; dishes are charged separately)   |
| Start a meal subscription            | **Not possible** from the UI                             |
| Vendor signup, verification, publish | Works, except that no email is sent without a Resend key |
| Vendor manages orders                | **Partly broken**                                        |
| Staff invitation                     | Works only once the store is published                   |
| Platform admin sign-in               | **Broken** on the platform host                          |
| Platform admin manages vendors       | **Broken** on the platform host                          |
| Support session (impersonation)      | **Broken**                                               |
| Vendor pays for a plan               | **Broken** (plan never changes); run without Paystack    |

### Diner: browse to order

1. **Dish and package pages return 500 in production and 200 in development.** CONFIRMED on two vendors. Both pages export an empty `generateStaticParams` (`src/app/menu/items/[slug]/page.tsx:186`, `src/app/packages/[slug]/page.tsx:120`), so the build treats them as static, and then they read request headers. The server log shows `DYNAMIC_SERVER_USAGE`.
2. **The package page would still show the wrong vendor once that is fixed.** CONFIRMED. It fetches its data from `NEXT_PUBLIC_BASE_URL` (`src/app/packages/[slug]/page.tsx:44`), one fixed host for every vendor. Called that way, a second vendor's package returns 404.
3. **A signed-in cart doubles on each full page load.** CONFIRMED: 1, 2, 4, 8, 16, 32, up to a cap of 50. On load the client sends its saved copy of the server cart to the sync endpoint (`src/stores/cart-store.ts:479-480`), which adds it to the same cart (`src/app/api/cart/sync/route.ts:113-118`).
4. **Placing an order saves it, then tells the customer it failed.** CONFIRMED, 4 out of 4 attempts. The messages are "Failed to create order" and "Unable to connect to the server". The cart stays full and the button stays live, so each retry creates another real order. `apiPost` already returns the inner `data` (`src/lib/api-client.ts:105`), and the hook reads `.data` again (`src/hooks/mutations/use-order-mutations.ts:51,55`). The type parameter is wrong too, which is why TypeScript does not catch it.
5. **The confirmation page fails as well.** CONFIRMED. `useOrder` reads `data.order` (`src/hooks/queries/use-order-queries.ts:44`), but the API returns the order itself (`src/app/api/orders/route.ts:539`).
6. **Checkout shows invented business details for every vendor.** CONFIRMED: a Toronto pickup address and phone number, fixed opening hours, Canadian provinces and postal codes only, and a $3.99 delivery fee where $5.99 is charged (`src/components/checkout/delivery-selection.tsx:25,100-107`, `order-scheduling.tsx:69-70,213`, `address-form.tsx:33-47`). Tax is 13% for everyone; an order in naira was charged Ontario's rate.

### Diner: meal subscriptions

CONFIRMED by code trace. The subscription form exists only inside `PackageCustomizationModal`, which nothing renders. If a subscription were created through the API, no job or admin screen would act on it: `nextDelivery` is read only by the diner's own subscription page.

### Vendor: signup to running the kitchen

1. Signup creates the vendor and owner. Confirming the email starts the trial, and adding the first dish publishes the store. This worked end to end. I set the verification token directly in the database, because no email was sent.
2. **Without `RESEND_API_KEY`, signup still tells the owner to check their email.** CONFIRMED (`src/lib/notifications.ts:60-64` returns success).
3. **The dashboard shows "Failed to load dashboard metrics".** CONFIRMED. The endpoint omits the `success` flag that the client requires (`src/app/api/admin/dashboard/stats/route.ts:273`, `src/lib/api-client.ts:48`).
4. **The order cards show zero orders.** CONFIRMED. The API sends `totalOrders`, `pendingOrders` and `completedOrders`; the screen reads `total`, `pending` and `delivered` (`src/components/admin/orders/orders-stats.tsx:48,57,75`).
5. **Changing an order's status saves, then reports failure**, for the same reason as order placement (`use-order-mutations.ts:126`). CONFIRMED.
6. **A single order can jump to any status.** CONFIRMED: `PENDING → DELIVERED → PENDING` was accepted.
7. **Nothing tells the vendor a new order has arrived.** CONFIRMED by code trace. Only the customer is emailed, and the admin order list does not poll (`src/hooks/queries/use-admin-queries.ts`, `useAdminOrders`).
8. Contact messages are stored and emailed, but no screen lists them. CONFIRMED by code trace.

### Accounts and isolation

1. **A vendor owner can read another vendor's orders**, including the customer's name, email and phone. CONFIRMED by signing in as one vendor's owner and requesting another's order and customer id. `GET /api/orders` does not filter by vendor (`src/app/api/orders/route.ts:498,526-527,587`). It needs a known id; the admin orders endpoint correctly returned 404.
2. **Disabling an account has no effect.** CONFIRMED. A disabled diner kept their session, signed in again and placed an order. `isVerified` is written but never checked at sign-in or in `src/lib/auth.ts`.
3. There is no password reset. CONFIRMED by search.

### Platform admin

1. **Sign-in fails on the platform host** with 404 "Store not found". CONFIRMED with a production build and a realistic hostname. The login route needs a vendor for the hostname (`src/app/api/auth/login/route.ts:71`), and `admin.<domain>` is not one. It works on `admin.localhost`, which hides the problem in development.
2. **The console cannot list, create or edit vendors.** CONFIRMED. It calls `/api/admin/vendors`, which the platform host redirects to `/platform` (`src/lib/platform-host.ts:135-145`).
3. **A support session cannot open `/admin`.** CONFIRMED. The handoff works and the API accepts the session, but middleware checks only `auth-token` (`middleware.ts:139`) and redirects to the login page. "End session" also returns 404, because middleware blocks `/api/platform/*` on vendor hosts (`middleware.ts:74-82`).

### Vendor billing

Not tested against Paystack itself. In Phase 2 I ran the billing service with a stand-in provider, which confirmed the first and third points and one more: **with no Paystack key set, a production build accepts forged billing events** (ISS-05).

- A successful payment updates the vendor's status and period but never its plan (`src/lib/billing/service.ts`).
- Checkout returns the vendor to `/admin/settings/billing`, which is a 404.
- If applying a webhook fails, Paystack's retry is treated as a duplicate and dropped.
- The billing sweep, which ends trials and suspends unpaid vendors, needs a scheduler, and none is configured.

## 7. External integrations

| Service        | Used for                      | Without it                                                           | Tested                                                   |
| -------------- | ----------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------- |
| PostgreSQL     | All data                      | App does not work; `/api/health` returns 503                         | Yes, throwaway local instance                            |
| Resend         | All email                     | Mail is skipped and reported as sent                                 | Skip path only                                           |
| Paystack       | Vendor subscriptions          | Billing unavailable                                                  | Only that unsigned webhooks get 401                      |
| Upstash Redis  | Shared rate limits            | Falls back to per-process counters; `/api/health` reports `degraded` | Fallback only; repeated bad logins were blocked with 429 |
| Vercel Blob    | Image uploads                 | Not exercised                                                        | No                                                       |
| Sentry         | Error reporting               | Not exercised                                                        | No                                                       |
| Analytics hook | Optional forwarding of events | Ignored                                                              | No                                                       |
| Scheduler      | `GET /api/cron/billing-sweep` | Trials and overdue accounts never move on                            | Only that it refuses to run without `CRON_SECRET`        |

## 8. Running it locally

These steps worked in a clean copy with an empty PostgreSQL 17 database:

```bash
pnpm install --frozen-lockfile
export DATABASE_URL="postgresql://USER@127.0.0.1:5432/DBNAME?schema=public"
export JWT_SECRET="any long random string"
pnpm exec prisma migrate deploy
pnpm db:seed                     # empty database only; see below
pnpm platform-admin:create you@example.com 'a-password'
pnpm dev                         # storefront: http://localhost:3000
```

- The platform console is on `http://admin.localhost:3000`.
- To open another vendor's store, use a hostname with three labels, such as `http://<subdomain>.shop.localhost:3000`. **`<subdomain>.localhost:3000` shows Mina Kitchen instead**, because two-label hosts always resolve to the default vendor (`src/lib/vendor.ts:51`). The app generates links in that two-label form in development (`src/lib/platform-host.ts:192`). CONFIRMED: I ran the hostname resolver, and traced the link format in the code.
- To see what customers would see, use `pnpm build && pnpm start`. **Development mode hides the 500s and the platform login failure.**

### What passed and what failed

| Command                          | Result                                                               |
| -------------------------------- | -------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Pass                                                                 |
| `prisma migrate deploy` (empty)  | Pass, 25 migrations; no drift from the schema                        |
| `pnpm type-check`                | Pass                                                                 |
| `pnpm type-check:test`           | **Fail**: 21 errors in 9 test files                                  |
| `pnpm lint`, `pnpm format:check` | Pass (8 unused-variable warnings)                                    |
| `pnpm test`                      | Pass: 803 passed, **68 skipped**, 4 whole suites skipped             |
| `pnpm build`                     | Pass                                                                 |
| `pnpm db:seed`                   | Pass the first time; **fails if run again** and duplicates addresses |

- **Why `type-check:test` fails:** 18 calls pass one argument to route handlers that now need two, one mock has the wrong type, and two lines assign to the read-only `NODE_ENV`. CI runs this step (`.github/workflows/ci.yml`), so it would fail there.
- **CI may fail even earlier.** SUSPECTED. `pnpm/action-setup@v4` is used without a version (`ci.yml:32,86`) and `package.json` has no `packageManager`. A look at the last CI run would settle it.
- **Why the tests miss the broken flows:** no test imports the order hooks, and nothing exercises a page together with its API in a production build.

## 9. Where the documentation is out of date

| Document says                                                                         | Code says                                                                               |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `README.md`: a single-restaurant app on Node 18+                                      | Multi-vendor platform; CI uses Node 22                                                  |
| `DEPLOYMENT.md`: `vercel.json` exists                                                 | It does not, so the billing sweep has no schedule                                       |
| `DEPLOYMENT.md` and the admin script's output: use `/admin/super-admin`               | It moved to `/platform`                                                                 |
| `DEPLOYMENT.md`: seed the hosted database                                             | The seed creates an owner account whose default password is printed on every login page |
| `CLAUDE.md` (last committed version): a storefront shows the vendor's data or nothing | Checkout shows invented contact details                                                 |

## 10. Secrets found (location and type only)

- `.env.development.local`: database connection strings and passwords, a JWT secret and a Vercel token. The file is ignored by git and every line is commented out, but the values are still on disk.
- `.env`: a local database URL and a JWT secret. Ignored by git.
- `dev.db`, an old SQLite database, is still in git history (`docs/DEVDB_HISTORY_REMEDIATION.md`).
- `prisma/seed.ts`, `src/components/auth/login-form.tsx` and `src/app/admin/login/page.tsx`: default passwords for the seeded accounts, shown publicly on the login pages.

## 11. What I still don't understand

**You answered:** what is deployed, that it is not live, and that the goal is an open platform (section 2).

**Still open.** I used these defaults in the plan, where they appear as decisions:

- Countries, tax and delivery fees: each restaurant sets its own.
- Meal packages and subscriptions: hidden at launch.
- The platform's name and domain: not chosen, so the code still says Mina Kitchen.
- Whether Neon was filled with the default accounts, and whether the credentials in section 10 have been changed: assumed yes and no.

**I could not check**

- GitHub issues, pull requests and CI history (`gh` is not installed).
- Real email, image upload, Paystack and Sentry behaviour, since I did not connect to live services.
- Behaviour on Vercel itself. I ran the production build locally and set hostnames by header.
- Restore from backup, and behaviour under load.
