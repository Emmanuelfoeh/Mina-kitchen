# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Mina's Kitchen — a Next.js 16 / React 19 food‑ordering web app for West African cuisine. The current branch (`multi-vendors`) is mid‑migration to a **multi‑tenant white‑label platform**; the working tree carries uncommitted `schema.prisma`, seed, and API‑route changes for it. Design docs: `docs/MULTI_TENANT_IMPLEMENTATION_SUMMARY.md`, `docs/TENANT_BRANDING_SYSTEM.md`, `docs/PHASE_*`. Original product specs live in `.kiro/specs/`.

## Commands

Package manager is **pnpm** (`pnpm-lock.yaml`). Run scripts as `pnpm <script>`.

| Task | Command |
|---|---|
| Dev server | `pnpm dev` (http://localhost:3000) |
| Production build | `pnpm build` (runs `prisma generate` first) |
| Lint / autofix | `pnpm lint` / `pnpm lint:fix` |
| Format / check | `pnpm format` / `pnpm format:check` |
| Type-check | `pnpm type-check` (`tsc --noEmit`) |
| All tests | `pnpm test` |
| Single test file | `pnpm test -- src/lib/__tests__/navigation.test.ts` |
| Tests by name | `pnpm test -- -t "calculates order total"` |
| Watch / coverage | `pnpm test:watch` / `pnpm test:coverage` |
| Bundle analysis | `pnpm build:analyze` |

Database (PostgreSQL, Prisma 7):

- `docker compose up -d` — local Postgres (`mina_kitchen`, `postgres`/`password`, :5432)
- `pnpm prisma generate` — regenerate client after **any** `schema.prisma` edit (also runs on `postinstall` and `build`)
- `pnpm prisma migrate dev --name <name>` — create + apply a migration locally
- `pnpm prisma migrate deploy` — apply migrations (prod; see `DEPLOYMENT.md`)
- `pnpm db:seed` — seed from `prisma/seed.ts`; `pnpm db:reset` — drop + re‑migrate + seed
- `pnpm db:studio` — Prisma Studio

`type-check` and Jest both **exclude** `**/__tests__/**`, `*.test.*`, and `prisma/seed.ts` (`tsconfig.json`).

Next 16's build runs an automatic dependency check that shells out to `pnpm install`. When `pnpm-lock.yaml` is out of sync with `node_modules` this aborts non‑interactively with `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`; run `CI=true pnpm build` (or `pnpm install` first) to get past it.

## Stack notes

- **App Router** under `src/app`. Path alias `@/*` → `src/*`.
- **React Compiler is enabled** (`reactCompiler: true` in `next.config.ts`) — do not add `useMemo` / `useCallback` / `memo` reflexively.
- **Tailwind CSS v4** — configured entirely in `src/app/globals.css` via `@theme`. There is **no `tailwind.config.ts`** despite `components.json` naming one.
- **shadcn/ui** ("new-york") primitives in `src/components/ui` (Radix + CVA + `cn()` from `src/lib/utils.ts`).
- `.svg` imports resolve to React components (SVGR via the webpack config in `next.config.ts`).
- Auth is a **custom JWT implementation, not NextAuth**, even though `NEXTAUTH_*` env vars appear in the deploy docs.

## Architecture

### Database access
Single Prisma singleton: `import { db } from '@/lib/db'`. It runs through the `@prisma/adapter-pg` driver over a `pg` Pool and is cached on `globalThis` outside production.

### JSON-as-string columns
Several Prisma fields store JSON encoded as `String` and must be `JSON.parse` / `JSON.stringify`d at the boundary:
`MenuItem.tags`, `Package.features`, `PackageItem.includedCustomizations`, `CartItem.selectedCustomizations`, `OrderItem.customizations`, `Tenant.settings`.
`MenuItem.allergens` is a real `String[]`. All money fields are `Float`.

### Multi-tenancy
- Every core model (`User`, `MenuCategory`, `MenuItem`, `Package`, `Order`, `Cart`) has a `tenantId` FK to `Tenant` (cascade delete). Uniqueness is now **compound per tenant**: `@@unique([tenantId, email])`, `[tenantId, name]`, `[tenantId, slug]`, `[tenantId, orderNumber]`, `[tenantId, categoryId, name]`. Single‑field `findUnique({ where: { email } })` / `{ slug }` / `{ orderNumber }` lookups no longer type‑check — use `findFirst` or the compound key.
- **Tenant resolution**: `src/proxy.ts` reads the `Host` header, derives the subdomain, and sets `x-tenant-subdomain` / `x-tenant-hostname` request headers (`localhost` / apex → `default`, `sub.localhost` / `sub.domain.tld` → `sub`). Server code then calls `src/lib/tenant-context.ts` — `getCurrentTenantId()`, `getCurrentTenant()`, `requireTenant()` — which resolve the `Tenant` row via `src/lib/tenant.ts`.
- **Every API query must be tenant‑filtered.** Two patterns:
  - Public / unauthenticated routes: `const tenantId = await getCurrentTenantId();` then `where: { tenantId, ... }` (see `src/app/api/menu/items/route.ts`).
  - Authenticated routes (`requireAuth` / `requireAdmin`): scope by `user.tenantId` — `AuthUser` carries it (see `src/app/api/admin/users/route.ts`, `src/app/api/admin/dashboard/stats/route.ts`).
  - Single‑record lookups: `findFirst({ where: { id, tenantId } })`, never `findUnique({ where: { id } })` — verify ownership before `update` / `delete`.
- **Client branding**: `TenantProvider` (root layout) fetches `/api/tenant/current` and injects `--tenant-primary` / `--tenant-secondary` / `--tenant-accent` CSS vars; `<FeatureGate>` + `src/hooks/use-tenant.ts` gate UI by plan (`TRIAL` < `STARTER` < `PROFESSIONAL` < `ENTERPRISE`).
- **Roles**: `CUSTOMER`, `ADMIN` (manages own tenant), `SUPER_ADMIN` (platform‑wide — `/admin/super-admin`, `/api/admin/tenants`). `requireAdmin` admits both `ADMIN` and `SUPER_ADMIN`; `requireSuperAdmin` only the latter.
- Local multi‑tenant testing: add `127.0.0.1 <sub>.localhost` to `/etc/hosts`, then visit `http://<sub>.localhost:3000`.

### Request interception — `src/proxy.ts`
Next 16 renamed the `middleware` file convention to **`proxy`**; `src/proxy.ts` (exporting `proxy` + a `config.matcher`) is the single interceptor. **Do not add a `middleware.ts`** — Next.js hard‑errors the build when both a `proxy` and a `middleware` file exist. `proxy.ts` does, in order: tenant header injection (all routes, including `/api/*`), rate limiting (`/api/auth`, `/api/contact`, `/api/orders`), JWT gating of `/api/admin/*` and `/admin/*` pages (allows `ADMIN` + `SUPER_ADMIN`), legacy‑URL redirects (`/item/*` → `/menu/items/*`, etc.), and security headers via `SecurityHeaders`.

### Auth
`src/lib/auth.ts`: `getAuthUser(request)` verifies the `auth-token` httpOnly cookie (or `Authorization: Bearer`) — HS256 via `jose`, 24 h expiry, signed with `JWT_SECRET` (falls back to an insecure literal if unset — always set it). It returns `AuthUser` including `tenantId`. Wrap route handlers with `requireAuth` / `requireAdmin` / `requireSuperAdmin`. The login JWT payload carries `userId`, `email`, `role`, `tenantId`. Passwords are bcrypt (cost 12–14). Login/register additionally run `SecurityMiddleware.validateRequest` plus an in‑memory (non‑distributed) failed‑attempt lockout, and resolve the tenant via `getCurrentTenantId()` before looking up the user by `tenantId_email`.

### Data fetching (client)
TanStack Query; provider in `src/app/layout.tsx`, client from `src/lib/query-client.ts` (`getQueryClient()`).
- Query keys: **always** use the hierarchical factory in `src/lib/query-keys.ts` — never inline key arrays.
- Hooks live in `src/hooks/queries/*` and `src/hooks/mutations/*`, re‑exported from `src/hooks` (and `src/hooks/queries`).
- HTTP goes through `src/lib/api-client.ts` (`apiGet` / `apiPost` / `apiPut` / `apiPatch` / `apiDelete` → `apiFetch`), which throws `ApiError` and expects the response envelope below.

### API response envelope
Route handlers return `{ success: true, data, message? }` on success and `{ error, details? }` with an appropriate status on failure. Validate input with Zod; on `ZodError` return `400` with `error.issues`. `api-client.ts` depends on this shape.

### Client state (Zustand)
`src/stores`: `useCartStore` (persisted to `localStorage`), `useUserStore`, `useAdminStore`, `subscription-store`. The cart is deliberately dual — Zustand store **plus** server `Cart` / `CartItem`, reconciled by `use-cart-sync` / `use-integrated-cart` / `cart-persistence-provider`. See `docs/CART_AND_CHECKOUT_SYSTEM.md`.

### App structure
- Storefront: `/menu`, `/menu/items/[slug]`, `/packages/[slug]`, `/checkout`, `/orders`, `/profile`, `/subscriptions`, `/contact`.
- Admin: `/admin/*` (menu, orders, packages, customers, users) + `/admin/super-admin`. Plus `/admin/login`, `/auth/login`, `/auth/register`.
- API: `src/app/api/admin/*` (tenant‑scoped, admin‑gated), `src/app/api/*` storefront, `/api/tenant/current`, `/api/auth/*`.
- `ConditionalNav` / `ConditionalFooter` / `ConditionalCartSidebar` suppress storefront chrome on admin/auth routes.

### Testing
`next/jest` + `jsdom`; `jest.setup.js` mocks `next/navigation` and `matchMedia`. Both plain unit tests and property‑based tests (`fast-check`). Test files match `**/__tests__/**` or `*.(test|spec).(ts|tsx|js)`.

## Environment

`.env*` is gitignored; copy `.env.example`. `DATABASE_URL` and `JWT_SECRET` are required. Others: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_GA_TRACKING_ID`, `BLOB_READ_WRITE_TOKEN` (Vercel Blob for uploads in prod; local uploads write to `public/uploads/*`, gitignored). `src/lib/db.ts` auto‑loads `dotenv` outside production.

Seed data (`prisma/seed.ts`): default tenant subdomain `default` (id `default_tenant_id`); `admin@minakitchen.ca` / `admin123`; `customer@minakitchen.ca` / `customer123`.

Legacy artifacts to ignore: `dev.db` (SQLite; the schema is Postgres now) and the SQLite references in `SETUP.md`.
