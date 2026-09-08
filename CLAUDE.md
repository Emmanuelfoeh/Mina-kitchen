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

In a Server Component, call `forVendor(vendorId)` directly after `getCurrentVendorId()`.

**Do not write `where: { vendorId }` by hand on a scoped client** — the extension adds it, and naming a _different_ vendor throws `VendorScopeError` rather than being silently overridden. Two things it deliberately does not scope, both documented in `db-scoped.ts`: nested relation filters (reach the scope through the parent, e.g. `where: { order: { vendorId: vendor.id } }` on `OrderItem`) and raw SQL. Creates still pass `vendorId: vendor.id` explicitly because Prisma's generated input types require it; the extension verifies it matches.

Cross-vendor work uses the unscoped `db` from `@/lib/db` explicitly, which is what makes it visible in review. `PLATFORM_ADMIN` is the platform-level role that manages all vendors (see `src/app/admin/super-admin/`, `src/app/api/admin/vendors/`); those endpoints stay on `requirePlatformAdmin` + unscoped `db`.

### Audit log

`src/lib/audit.ts` — `recordAudit({ action, actor, target, vendor, before, after, request })` writes one append-only row. Every privileged action must write one: vendor lifecycle, plan and status changes, staff/user changes, order status and payment changes. Use an `AuditAction` constant rather than a string literal, and `changedFields(before, after)` so the entry records only what moved. It never throws, redacts secret-looking keys, and holds no foreign keys — the log has to outlive the records it describes.

### Auth

JWT-based, in `src/lib/auth.ts`, using `jose` (Edge-compatible) for verification. Token comes from the `auth-token` cookie or `Authorization: Bearer` header. Wrap route handlers with:

- `withVendor(options, handler)` — **the default for anything vendor-scoped** (see above).
- `requirePlatformAdmin(handler)` — `PLATFORM_ADMIN` only, for cross-vendor platform endpoints that must not be bound to one vendor.
- `requireAuth` / `requireAdmin` remain for the few handlers that resolve the vendor themselves (e.g. `/api/orders`, which runs its own security middleware first).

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

### The platform plane

The operator and the vendors are **separate hosts**, not separate sections. `PLATFORM_ADMIN_HOST` (e.g. `admin.minakitchen.ca`; `admin.localhost` in dev) serves `/platform/*` and `/api/platform/*` and nothing else; on a vendor host those paths 404 whoever holds the session. `src/lib/platform-host.ts` is the boundary and is Edge-safe. Unset in production means the platform plane is unreachable — the safe way to be misconfigured.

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

### Vendor self-service

- **`/admin/settings`** + `GET|PATCH /api/admin/vendor` — a vendor edits its own branding, business details and opening hours, without a platform admin. The schema is an **allowlist**: `subdomain`, `customDomain`, `plan`, `status`, `billingCycle` and `trialEndsAt` are not in it, because a vendor that could set its own status could un-suspend itself. The `settings` JSON blob is merged, never replaced — it also holds plan limits and feature flags this endpoint knows nothing about.
- **Subdomain rules** live in `src/lib/subdomain.ts` — reserved words, format, suggestion — shared by signup and the platform admin. It is deliberately free of any DB import (the signup form imports it in the browser; `@/lib/db` there drags `pg` in and fails the build). The database check is `src/lib/subdomain-availability.ts`.
- **Staff invitations** (`src/lib/invitations.ts`, `/api/admin/staff/invitations`, `/auth/accept-invitation`) — the vendor names an address and a role; the invitee proves they own it and sets their own password. Tokens are stored as a SHA-256 hash, never in the clear, and re-inviting replaces the row so an address never has two live tokens. Accepting when an account already exists **promotes** it and leaves the password untouched — otherwise "invite a colleague" would be an account-takeover path. `POST /api/admin/users` now creates diners only.

### Database access

- `src/lib/db.ts` exports a singleton `db` (PrismaClient) using the `@prisma/adapter-pg` driver adapter over a `pg` Pool. Always import `{ db }` from `@/lib/db`; do not instantiate PrismaClient elsewhere.
- Postgres provider. Some fields are JSON-encoded **strings** in the DB and parsed in app code (e.g. `Vendor.settings`, `MenuItem.tags`, `Package.features`) — `allergens` is a real `String[]`. Be careful which is which when reading/writing.
- Money columns are `Decimal(10,2)`. `db.ts` patches `Prisma.Decimal.toJSON` to emit a **number**, so API responses stay numeric — but in server-side arithmetic a Decimal read from the DB must be wrapped with `Number(...)` (it is not a JS number), and Decimal values must be converted before crossing the server→client component boundary.

### Data layer on the client

State and server-cache are split:

- **TanStack Query** is the source of truth for server data. Hooks live in `src/hooks/queries/` (reads) and `src/hooks/mutations/` (writes); query key factories in `src/lib/query-keys.ts`; client config in `src/lib/query-client.ts` and `src/components/providers/query-provider.tsx`.
- **Zustand** stores in `src/stores/` hold UI/client state: `cart-store.ts` (persisted, with server sync), `user-store.ts`, `admin-store.ts`, `subscription-store.ts`.
- The cart is the trickiest piece: `cart-store` persists to localStorage and syncs to the server for authenticated users (`use-cart-sync.ts`, `use-integrated-cart.ts`, `/api/cart`).

### Routing layout

`src/app/` (App Router). Public storefront routes (`/menu`, `/packages`, `/checkout`, etc.), customer auth under `/auth`, admin dashboard under `/admin` (with `/admin/super-admin` for platform admins), and API routes under `/app/api/**` (`route.ts` handlers). Branding/metadata is vendor-aware (`src/lib/vendor-metadata.ts`).

### Validation

Request bodies are validated with **Zod** schemas defined inline in route files (and shared ones in `src/lib/validations.ts`). Follow the existing pattern: define the schema, `parse`, then build the vendor-scoped Prisma query.

## Conventions

- Path alias `@/*` → `./src/*`.
- React Compiler is enabled (`reactCompiler: true` in `next.config.ts`).
- Testing: Jest + React Testing Library (jsdom). Tests live in `__tests__/` dirs or `*.test.ts(x)`. `jest.setup.js` mocks the router and polyfills `fetch`/`TextEncoder`; `@/` is mapped in `jest.config.js`. Focused auth/vendor tests live in `src/lib/__tests__/`. (`fast-check` is a dependency but not currently used.)
- `prisma/seed.ts` is excluded from `tsconfig` and run via `tsx`.

## Reference docs

Deeper design notes live in `docs/` (multi-vendor implementation, branding system, super-admin dashboard) and `.kiro/specs/` (original feature specs). `DEPLOYMENT.md` covers Vercel deployment; required env vars are in `.env.example` (`DATABASE_URL`, `JWT_SECRET`, etc.).
