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
3. **`src/lib/vendor-access.ts`** — the single access table: `vendorAccess(vendor)` / `canServe(vendor, surface)` decide whether a vendor may be served on the `storefront` or `admin` surface. Every status check goes through here; do not re-derive one.
4. **`src/lib/request-context.ts`** — **`withVendor()`**, the chokepoint for route handlers.
5. **`src/lib/db-scoped.ts`** — **`forVendor(vendorId)`**, a Prisma client bound to one vendor.
6. **`src/lib/vendor-context.ts`** — `getCurrentVendor(surface)` / `getCurrentVendorId(surface)` for Server Components, reading the middleware headers via `next/headers`. Both default to the `storefront` surface.
7. **`src/hooks/use-vendor.ts`** + **`src/components/vendor/`** — client-side branding (colors/logo) via `/api/vendor/current`; `VendorProvider` is mounted in `src/app/layout.tsx`.

**Route handlers use `withVendor`, and take their Prisma client from the context.** It resolves the vendor, applies the access table, authenticates, checks the role, and hands back a client already bound to the vendor — so a `where` clause cannot forget the scope:

```ts
export const GET = withVendor({ role: 'ADMIN' }, async (request, { db }) => {
  const items = await db.menuItem.findMany(); // already vendor-scoped
  return NextResponse.json({ items });
});
```

- Options: `role` (`'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN'`; `SUPER_ADMIN` satisfies `ADMIN`), `auth` (`'required' | 'optional' | 'none'`), `surface` (defaults to `admin` when a privileged role is required, `storefront` otherwise).
- Dynamic routes pass the params type: `withVendor<{ params: Promise<{ id: string }> }>({ role: 'ADMIN' }, async (request, { db }, { params }) => …)`.
- The context also carries `vendor`, `user`, and `actor` (ready for `recordAudit`). Declaring a `role` or `auth: 'required'` narrows `user` to non-null.

In a Server Component, call `forVendor(vendorId)` directly after `getCurrentVendorId()`.

**Do not write `where: { vendorId }` by hand on a scoped client** — the extension adds it, and naming a _different_ vendor throws `VendorScopeError` rather than being silently overridden. Two things it deliberately does not scope, both documented in `db-scoped.ts`: nested relation filters (reach the scope through the parent, e.g. `where: { order: { vendorId: vendor.id } }` on `OrderItem`) and raw SQL. Creates still pass `vendorId: vendor.id` explicitly because Prisma's generated input types require it; the extension verifies it matches.

Cross-vendor work uses the unscoped `db` from `@/lib/db` explicitly, which is what makes it visible in review. `SUPER_ADMIN` is the platform-level role that manages all vendors (see `src/app/admin/super-admin/`, `src/app/api/admin/vendors/`); those endpoints stay on `requireSuperAdmin` + unscoped `db`.

### Audit log

`src/lib/audit.ts` — `recordAudit({ action, actor, target, vendor, before, after, request })` writes one append-only row. Every privileged action must write one: vendor lifecycle, plan and status changes, staff/user changes, order status and payment changes. Use an `AuditAction` constant rather than a string literal, and `changedFields(before, after)` so the entry records only what moved. It never throws, redacts secret-looking keys, and holds no foreign keys — the log has to outlive the records it describes.

### Auth

JWT-based, in `src/lib/auth.ts`, using `jose` (Edge-compatible) for verification. Token comes from the `auth-token` cookie or `Authorization: Bearer` header. Wrap route handlers with:

- `withVendor(options, handler)` — **the default for anything vendor-scoped** (see above).
- `requireSuperAdmin(handler)` — `SUPER_ADMIN` only, for cross-vendor platform endpoints that must not be bound to one vendor.
- `requireAuth` / `requireAdmin` remain for the few handlers that resolve the vendor themselves (e.g. `/api/orders`, which runs its own security middleware first).

Auth is **vendor-bound**: the JWT carries `vendorId`, and `getAuthUser` rejects a token presented against a different vendor — and, since Phase 1, against a vendor closed on that role's surface, so suspension is enforced on every path into the app rather than only the ones that asked for a vendor id. `SUPER_ADMIN` is exempt (operates across vendors). `getJwtSecret()` throws if `JWT_SECRET` is missing/<32 chars — there is no insecure fallback. `AuthUser` includes `vendorId`. Roles are `CUSTOMER | ADMIN | SUPER_ADMIN` (`UserRole` enum).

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
