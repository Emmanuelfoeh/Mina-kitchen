# Deployment Guide - Mina's Kitchen

This guide covers deploying the Mina's Kitchen application to Vercel with a PostgreSQL database.

## Prerequisites

- Vercel account
- GitHub repository with your code
- Database provider (Vercel Postgres, Supabase, Neon, or Railway)

## Environment Variables

Create these environment variables in your Vercel project settings:

### Required Variables

```bash
# Database
DATABASE_URL="postgresql://username:password@host:port/database"

# Authentication. Must be 32+ characters — auth fails closed without it.
JWT_SECRET="your-secure-jwt-secret-here"

# Image uploads (Vercel Blob; provided automatically on Vercel)
BLOB_READ_WRITE_TOKEN=""
```

### Strongly Recommended

```bash
# Rate limiting. Without these, limits fall back to per-instance in-process
# counters — on serverless each instance keeps its own, so a "10 per 15 min"
# login limit is really 10 per instance and resets on every cold start.
# /api/health reports "degraded" when unset in production.
#
# Vercel KV was sunset in Dec 2024. Provision Upstash Redis from the Vercel
# Marketplace (Storage > Redis), which injects KV_REST_API_* automatically, or
# set the UPSTASH_* pair directly. Either pair is accepted.
UPSTASH_REDIS_REST_URL=""
UPSTASH_REDIS_REST_TOKEN=""

# Transactional email. Order confirmations and contact-form notifications are
# skipped (and logged) when unset.
RESEND_API_KEY=""
RESEND_FROM_EMAIL="Mina's Kitchen <onboarding@resend.dev>"
```

### Optional

```bash
# Public site URL, used as the fallback when a request host does not resolve
# to a known vendor.
NEXT_PUBLIC_SITE_URL="https://minakitchen.ca"
NEXT_PUBLIC_BASE_URL="https://minakitchen.ca"

# Content-Security-Policy. The policy ships as Report-Only by default; set this
# to "true" to enforce it once the reports are clean.
CSP_ENFORCE="false"

# Log level. Production defaults to "warn" (debug/info are dropped).
LOG_LEVEL="warn"

# Error monitoring
SENTRY_DSN=""
NEXT_PUBLIC_SENTRY_DSN=""
# Only needed to upload source maps at build time (CI):
SENTRY_ORG=""
SENTRY_PROJECT=""
SENTRY_AUTH_TOKEN=""

# Analytics
NEXT_PUBLIC_GA_TRACKING_ID=""
ANALYTICS_WEBHOOK_URL=""
ANALYTICS_WEBHOOK_TOKEN=""

# Contact details shown in transactional email footers
CONTACT_EMAIL="hello@minakitchen.ca"
CONTACT_PHONE=""

# Google Search Console verification
GOOGLE_SITE_VERIFICATION=""
```

> **Removed:** earlier versions of this guide listed `NEXTAUTH_SECRET`,
> `NEXTAUTH_URL`, `UPLOAD_DIR` and `MAX_FILE_SIZE`. None are read anywhere in
> the codebase — authentication uses `JWT_SECRET` directly and uploads go to
> Vercel Blob. Setting them has no effect.

### Generate a secure JWT secret

```bash
openssl rand -hex 32
```

## Creating the First Super Admin

The platform-management area at `/admin/super-admin` — vendor CRUD, plan and
status changes, cross-vendor statistics — requires the `PLATFORM_ADMIN` role.

**Nothing in the application can grant that role.** The user schema restricts
`role` to `CUSTOMER` and `VENDOR_OWNER` specifically so the privilege cannot be
self-assigned over HTTP, and the seed creates neither. On a fresh install the
super-admin area is therefore unreachable until you bootstrap it:

```bash
# Create a new super admin (a strong password is generated and printed once)
pnpm platform-admin:create you@example.com

# …or set the password yourself
pnpm platform-admin:create you@example.com 'YourPassword123'

# …or promote an existing admin, keeping their current password
pnpm platform-admin:create existing-admin@example.com
```

Running it requires database credentials, so it grants no access the operator
did not already have — it just does the job correctly (proper bcrypt cost,
vendor binding, password-policy validation) instead of by hand-written SQL.

It is idempotent: re-run it to promote someone, or pass a new password to reset
theirs. Supplying a password stamps `passwordChangedAt`, which signs that user
out everywhere else.

A `PLATFORM_ADMIN` still belongs to a vendor row (the default one) to satisfy the
foreign key, but `getAuthUser` exempts the role from vendor binding, so it
operates across every store on the platform.

## Continuous Integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:
type-check (app and tests), lint, the full test suite, and a production build.

### Required repository secrets

| Secret              | Purpose                                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_DATABASE_URL` | Postgres connection string for the **hosted test database**. Its name must contain `test` — `src/test/db.ts` refuses to run otherwise, which is what stops CI ever pointing at production or a developer's database. |
| `TEST_JWT_SECRET`   | Any value of 32+ characters. Auth fails closed without it.                                                                                                                                                           |

Create the test database once, then apply migrations to it:

```bash
DATABASE_URL="<TEST_DATABASE_URL>" npx prisma migrate deploy
```

CI applies pending migrations itself on each run, so this is only needed to
create the schema the first time.

### Why the workflow is serialised

Route tests truncate every table between tests. Two CI runs sharing one hosted
database would wipe each other's fixtures mid-run, so the workflow declares a
`concurrency` group — only one run touches the database at a time. Queued runs
wait rather than cancel.

If that queueing becomes a bottleneck, the alternatives are a Postgres service
container per run, or a schema per worker.

### Migrations in the release

`package.json` defines two build scripts:

- `build` — `prisma generate && next build`. Used locally and in CI; touches no
  database.
- `vercel-build` — `prisma generate && prisma migrate deploy && next build`.
  Vercel prefers this script when it exists, so deploys apply pending
  migrations before the new build takes traffic.

Previously nothing ran `prisma migrate deploy`, so schema changes reached
production only if someone remembered to migrate by hand.

**Preview deployments run `vercel-build` too.** Give preview environments their
own `DATABASE_URL`, or a preview deploy will migrate the production database.

## Database Setup Options

### Option 1: Vercel Postgres (Recommended)

1. Go to your Vercel project dashboard
2. Navigate to the "Storage" tab
3. Click "Create Database" and select "Postgres"
4. Follow the setup wizard
5. Copy the `DATABASE_URL` from the connection details

### Option 2: Supabase

1. Create a new project at [supabase.com](https://supabase.com)
2. Go to Settings > Database
3. Copy the connection string and replace `[YOUR-PASSWORD]` with your password
4. Use this as your `DATABASE_URL`

### Option 3: Neon

1. Create a new project at [neon.tech](https://neon.tech)
2. Copy the connection string from the dashboard
3. Use this as your `DATABASE_URL`

### Option 4: Railway

1. Create a new project at [railway.app](https://railway.app)
2. Add a PostgreSQL service
3. Copy the connection string from the service variables
4. Use this as your `DATABASE_URL`

## Deployment Steps

### 1. Prepare Your Repository

Ensure your code is pushed to GitHub with all the latest changes:

```bash
git add .
git commit -m "Prepare for deployment"
git push origin main
```

### 2. Create Vercel Project

1. Go to [vercel.com](https://vercel.com) and sign in
2. Click "New Project"
3. Import your GitHub repository
4. Configure the project:
   - **Framework Preset**: Next.js
   - **Root Directory**: `./` (if your Next.js app is in the root)
   - **Build Command**: `pnpm run build` (or leave default)
   - **Output Directory**: `.next` (leave default)
   - **Install Command**: `pnpm install` (or leave default)

### 3. Configure Environment Variables

In your Vercel project settings:

1. Go to "Settings" > "Environment Variables"
2. Add all the required environment variables listed above
3. Make sure to set them for "Production", "Preview", and "Development" environments

### 4. Configure Build Settings

The project includes a `vercel.json` configuration file that should handle most settings automatically. If you need to customize:

```json
{
  "version": 2,
  "framework": "nextjs",
  "buildCommand": "pnpm run build",
  "installCommand": "pnpm install",
  "functions": {
    "app/api/**/*.ts": {
      "maxDuration": 30
    }
  },
  "crons": []
}
```

### 5. Deploy

1. Click "Deploy" in Vercel
2. Wait for the build to complete
3. If the build fails, check the build logs for errors

## Post-Deployment Setup

### 1. Database Migration (Neon Database)

Since you're using Neon database, after successful deployment, you need to run database migrations on your Neon database:

**Method 1: Using Local Environment (Recommended)**

1. Ensure you have the Neon database URL from Vercel:

   ```bash
   # Your Neon DATABASE_URL should look like:
   # postgresql://neondb_owner:password@host-pooler.region.aws.neon.tech/neondb?sslmode=require
   ```

2. Run migrations against your Neon database:

   ```bash
   DATABASE_URL="your-neon-database-url-from-vercel" npx prisma migrate deploy
   ```

3. Seed your database with initial data (optional):
   ```bash
   DATABASE_URL="your-neon-database-url-from-vercel" npx prisma db seed
   ```

**Method 2: Using Vercel CLI**

1. Install Vercel CLI locally:

   ```bash
   npm i -g vercel
   ```

2. Link your project and pull environment variables:

   ```bash
   vercel link
   vercel env pull .env.local
   ```

3. Run migrations:
   ```bash
   npx prisma migrate deploy
   npx prisma db seed  # Optional: for sample data
   ```

### 2. Verify Neon Database Setup

You can verify your database is properly set up by:

1. **Using Neon Console**: Check your Neon dashboard to see the created tables
2. **Using Prisma Studio**:
   ```bash
   DATABASE_URL="your-neon-database-url" npx prisma studio
   ```
3. **Testing API endpoints**: Visit your deployed app and test the menu/packages pages

### 3. Sample Data Created

The seed script creates:

- **Admin user**: `admin@minakitchen.ca` (password: `admin123`)
- **Customer user**: `customer@minakitchen.ca` (password: `customer123`)
- **6 menu items** with customizations (Jollof Rice, Egusi Soup, etc.)
- **5 meal packages** (Daily, Weekly, Monthly plans)
- **Sample orders** for testing

**Important**: Change the default passwords after deployment for security!

### 3. Test Your Deployment

1. Visit your deployed URL
2. Test key functionality:
   - User registration/login
   - Menu browsing
   - Cart functionality
   - Admin dashboard (if applicable)
   - Order placement

## Troubleshooting

### Common Build Errors

#### TypeScript Errors

- Ensure all TypeScript errors are fixed locally first
- Run `pnpm run type-check` locally to verify

#### Missing Environment Variables

- Double-check all required environment variables are set in Vercel
- Ensure variable names match exactly (case-sensitive)

#### Database Connection Issues

- Verify your `DATABASE_URL` is correct
- Ensure your database allows connections from Vercel's IP ranges
- Check if your database provider requires SSL (most do)

#### Build Timeout

- If builds are timing out, consider optimizing your build process
- Check for any infinite loops or blocking operations during build

### Performance Optimization

#### Database

- Ensure proper database indexes are in place
- Use connection pooling if available
- Consider read replicas for high-traffic applications

#### Caching

- Leverage Vercel's Edge Network for static assets
- Implement proper cache headers for API responses
- Use Next.js built-in caching strategies

#### Monitoring

- Set up Vercel Analytics for performance monitoring
- Monitor database performance and query times
- Set up error tracking (Sentry, LogRocket, etc.)

## Maintenance

### Regular Updates

- Keep dependencies updated
- Monitor security advisories
- Update Node.js version as needed

### Database Maintenance

- Regular backups (most providers handle this automatically)
- Monitor database size and performance
- Clean up old data as needed

### Monitoring

- Set up uptime monitoring
- Monitor error rates and performance metrics
- Set up alerts for critical issues

## Security Considerations

- Use strong, unique secrets for JWT and NextAuth
- Enable HTTPS only (Vercel handles this automatically)
- Implement proper input validation
- Use environment variables for all sensitive data
- Regularly update dependencies for security patches
- Consider implementing rate limiting for API endpoints

## Support

If you encounter issues during deployment:

1. Check Vercel's build logs for specific error messages
2. Verify all environment variables are correctly set
3. Test the build locally with `pnpm run build`
4. Check database connectivity and permissions
5. Review this guide for any missed steps

For additional help, consult:

- [Vercel Documentation](https://vercel.com/docs)
- [Next.js Deployment Documentation](https://nextjs.org/docs/deployment)
- [Prisma Deployment Guide](https://www.prisma.io/docs/guides/deployment)

## Billing (Paystack)

Billing is optional. With `PAYSTACK_SECRET_KEY` unset the app runs with billing
disabled — the billing screen says so, and nothing tries to charge anyone. That
is the intended state until you have an account.

### 1. Environment

```
PAYSTACK_SECRET_KEY=sk_live_...
PAYSTACK_PLAN_STARTER_MONTHLY=PLN_...
PAYSTACK_PLAN_PROFESSIONAL_MONTHLY=PLN_...
PAYSTACK_PLAN_ENTERPRISE_MONTHLY=PLN_...
# ...and the _ANNUAL variants if you sell annual billing.
```

Create the plans in the Paystack dashboard. Price, currency and interval live
there and are deliberately **not** duplicated in this codebase — there should
only ever be one answer to "what does Professional cost", and it should be the
one that charges the card. The billing screen reads prices back from Paystack.

### 2. Webhook

Point Paystack at:

```
https://<your-domain>/api/billing/webhook
```

The **secret key doubles as the signing key** — there is no separate webhook
secret to configure. Deliveries are verified with HMAC-SHA512 over the raw
request body.

Events that matter: `charge.success`, `invoice.update`,
`invoice.payment_failed`, `subscription.create`, `subscription.disable`,
`subscription.not_renew`. Anything else is recorded and ignored.

The endpoint answers `200` for duplicates and for events naming a vendor that
does not exist, so Paystack does not retry what can never be processed. It
answers `500` only for genuine failures on our side, which _should_ be retried.

### 3. The sweep (required)

Some status changes are caused by a date passing rather than by a request:
a trial ending unpaid, a grace period running out, a cancellation reaching the
date it was paid through. Nothing notices these on its own.

```
pnpm billing:sweep
```

Run it from cron. Hourly is plenty; it is idempotent, so running it more often
is harmless. **Without it, a trial that ends unpaid stays TRIALING forever.**

On Vercel, add to `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/billing-sweep", "schedule": "0 * * * *" }] }
```

...or run `pnpm billing:sweep` from any scheduler that can reach the database.

### 4. What is not stored

No card details, at any point. The vendor is sent to Paystack to pay and comes
back; this system stores only opaque provider identifiers (`customer_code`,
`subscription_code`) and the amounts Paystack reports having charged.

## The platform plane

The platform operator's console lives on its own host, separate from every
vendor domain. Set:

```
PLATFORM_ADMIN_HOST=admin.yourplatform.com
```

Point that hostname at the same deployment. It then serves `/platform/*` and
`/api/platform/*` **and nothing else** — a storefront or a vendor admin does
not merely fail authorization there, it does not exist. Correspondingly, the
platform plane 404s on any vendor host, whoever is holding the session.

Leaving `PLATFORM_ADMIN_HOST` unset in production makes the platform plane
unreachable rather than open. That is deliberate: being misconfigured should
close a door, not leave one ajar.

In development, `admin.localhost:3000` works without any configuration.

### Bootstrapping

```
pnpm platform-admin:create you@example.com
```

Then sign in at `https://admin.yourplatform.com/platform/login`.

### Custom domains

A vendor claims a domain in their own settings, adds the TXT record shown, and
clicks verify. It appears in `/platform/domains` as VERIFIED. **Activating it
is what starts routing traffic**, and the server re-checks DNS at that moment
— a domain verified last week may have changed hands since.

You still need to point the domain at this deployment and provision TLS with
your host (Vercel: add it as a domain on the project). Activation sets
`Vendor.customDomain`, which is what the middleware resolves.
