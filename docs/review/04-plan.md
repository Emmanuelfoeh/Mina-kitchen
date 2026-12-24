# Mina Kitchen: plan to production

Phase 4 of the production-readiness review, written on 2026-12-24 for branch `multi-vendors` at commit `0a27848`.

The plan covers every Blocker and High issue in `02-issues.md` and every launch-required gap in `03-gaps.md`. Everything else is in the backlog at the end.

## How to read this

- **Size** measures the change, not the time. **S** is a few files with no data change. **M** is one area, possibly with a migration. **L** would be too big for one pull request, so there are none.
- **You** marks work only you can do, because it needs your accounts or a decision.
- Each acceptance check is something you can run or click. Checks that name a "browser test" use the setup from T-07.

## What I changed from the suggested order

1. **Securing the deployed test site comes first.** Its login page shows a working owner password, and that needs no code to fix.
2. **Separate databases and a first release move into Milestone 0.** Builds apply migrations on their own today. It is safer to prove the release path now, while the data is only test data.
3. **The Next.js security upgrade comes before the tests and fixes**, so they are written and checked against the version you will launch.
4. **The browser tests arrive together with the first fix.** Written alone, they would fail and block every pull request.

## Decisions for you

| ID  | Decision                        | Options                                                                    | My recommendation                                                                                                                                                               | Needed by |
| --- | ------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| D1  | Platform name and domain        | (a) Keep Mina Kitchen (b) New name and domain                              | **(b)**. Restaurants will not want a competitor's name in their address. Changing it after launch breaks every store link                                                       | T-36      |
| D2  | Where you launch                | (a) Any country (b) One or two countries first                             | **(b)**, with tax and fees set by each restaurant. Start where Paystack can bill                                                                                                | T-23      |
| D3  | Meal packages and subscriptions | (a) Hide both (b) Fix package pricing, hide subscriptions (c) Build both   | **(a)**. Packages are charged wrongly and subscriptions are never fulfilled. Bring packages back when a restaurant asks                                                         | T-15      |
| D4  | The current Neon database       | (a) Upgrade it (b) Start production on a new, empty database               | **(b)**. You said the deployment is only a test. Check that nothing in it is worth keeping; then a new database removes the seeded accounts and the migration doubt in one step | T-04      |
| D5  | Hosting plans                   | (a) Free plans (b) Paid Vercel and Neon                                    | **(b)** by launch. Vercel's free plan runs a cron job only once a day; also check its rules on commercial use and Neon's history period                                         | T-39      |
| D6  | First restaurants               | (a) Open signup on day one (b) Two or three invited restaurants, then open | **(b)**. Ordering fails in a production build today, so the first real orders need watching                                                                                     | T-44      |
| D7  | Custom domains at launch        | (a) Hide (b) Finish them first                                             | **(a)**. Every store has a subdomain, and finishing needs work with Vercel's API                                                                                                | T-15      |

**One question on D2:** in which country is your business registered? Paystack [lists currencies for Nigeria, Ghana, Kenya, South Africa and Côte d'Ivoire only](https://support.paystack.com/en/articles/2130690). If yours is elsewhere, ask Paystack before building on it, because you may need another provider for subscriptions. The code has a clean place to add one.

**Already settled, so not listed:** open signup with a 14-day trial, income from subscriptions only, and customers paying the restaurant directly.

---

## Milestone 0: Safe and running

**Done when** the test site is secured, CI is green, and the branch is deployed through a repeatable release.

### T-01 Secure the deployed test site (You)

- **Covers:** ISS-08, ISS-22
- **Where:** Vercel and Neon settings. No code.
- **Approach:** set a new, long, random `JWT_SECRET` in Vercel's production settings and redeploy. In Neon, change the password of, or delete, the seeded owner and customer accounts. Change the Vercel token and database password that are still in `.env.development.local`, then delete those lines.
- **Depends on:** nothing
- **Size:** S
- **Risks:** everyone is signed out. That is fine for a test site.
- **Check:** the login shown on the deployed `/admin/login` page no longer works.

### T-02 Remove the printed passwords and guard the seed

**Status:** done on 2026-12-24. The seed also refuses any database that is not on this machine, because hosted databases are normally seeded from a laptop.

- **Covers:** ISS-08
- **Files:** `src/components/auth/login-form.tsx`, `src/app/admin/login/page.tsx`, `prisma/seed.ts`, `DEPLOYMENT.md`
- **Approach:** delete both demo boxes and the passwords in the guide. Make the seed stop when `NODE_ENV` or `VERCEL_ENV` is `production`.
- **Depends on:** nothing
- **Size:** S
- **Risks:** none
- **Check:** `grep -rniE "demo (admin )?credentials" src` prints nothing, and `NODE_ENV=production pnpm db:seed` refuses to run.

### T-03 Make CI pass

**Status:** done on 2026-12-24. Every CI step passes in a clean local copy with Node 22. The first run on GitHub is still to come.

- **Covers:** ISS-24
- **Files:** the 9 test files that fail, `package.json`, `.github/workflows/ci.yml`
- **Approach:** pass the missing second argument in the 18 calls, correct the mock and the two `NODE_ENV` lines, and set `packageManager`. Use a Postgres service inside CI in place of a hosted test database, so CI needs no secrets.
- **Depends on:** nothing
- **Size:** S
- **Risks:** CI may reveal another failure once it gets further.
- **Check:** `pnpm type-check:test` reports no errors, and the CI run on the pull request is green.

### T-04 Separate environments, and migrate only on release

**Status:** code done on 2026-12-24. Rehearsed on two throwaway databases: a preview build with an extra migration left production unchanged. The Neon and Vercel settings, and D4, are still yours to do; the steps are in `DEPLOYMENT.md` under "One database per environment".

- **Covers:** ISS-23, GAP-20
- **Files:** `package.json` (`vercel-build`), a small release script, `DEPLOYMENT.md`. **You:** Neon and Vercel settings.
- **Approach:** create separate Neon databases for production, staging and previews. Let each build migrate only its own database, and migrate production only when `VERCEL_ENV` is `production`. Take a Neon snapshot before each production release.
- **Depends on:** D4
- **Size:** M
- **Risks:** a wrong connection string. Print the database host, without the password, in the build log.
- **Check:** open a pull request that contains a harmless migration. After its preview builds, the production `_prisma_migrations` table is unchanged.

### T-05 Upgrade Next.js and sharp

**Status:** done on 2026-12-24. Next.js 16.5.3, `sharp` 0.35.6 and `@sentry/nextjs` 10.78.2. The minimum of 16.4.5 below was too low: 16.5.2 fixes a middleware bypass. About 1,500 requests across the three sites were compared between the old and new builds. The add-to-cart path could not be tested, because dish pages already fail on both.

- **Covers:** ISS-07
- **Files:** `package.json`, `pnpm-lock.yaml`, possibly `middleware.ts` and `next.config.ts`
- **Approach:** move `next` to at least 16.4.5 and `sharp` to at least 0.35.5, and keep `eslint-config-next` in step. Read the release notes from 16.2 to 16.4 for changes to middleware and caching.
- **Depends on:** T-03
- **Size:** M
- **Risks:** changed middleware behaviour would affect how the three sites are kept apart. Check all three hosts by hand.
- **Check:** `pnpm audit --prod` lists nothing critical or high for `next` or `sharp`, and `pnpm build && pnpm test` pass.

### T-06 Merge the branch and release it to the test site

- **Covers:** ISS-22, ISS-23
- **Files:** the merge of `multi-vendors` into `main`. The only conflict is `DEPLOYMENT.md`; keep the branch's version.
- **Approach:** rehearse on staging, then release. This replaces the old code that has the built-in signing secret. Protect `main` so that changes need green CI.
- **Depends on:** T-01, T-02, T-03, T-04, T-05
- **Size:** S
- **Risks:** this is the first real use of the release path. The data is disposable, which is why it happens now.
- **Check:** the deployed `/api/health` answers, and `git grep -n "JWT_SECRET ||" main` prints nothing.

---

## Milestone 1: Safety net

**Done when** a broken page or a leak between restaurants fails CI.

### T-07 Browser tests, proven on the dish pages

**Status:** done on 2026-12-24. Dish pages open on both test restaurants, and four browser tests cover them, including adding a dish to the cart from the menu. All four fail when `generateStaticParams` is put back. CI runs them in a new "Browser tests" job, which has not run on GitHub yet. Package pages still answer 500 until T-15, as planned.

- **Covers:** ISS-01, GAP-21
- **Files:** `src/app/menu/items/[slug]/page.tsx`, a new `e2e/` folder, `.github/workflows/ci.yml`
- **Approach:** add Playwright tests that run against `pnpm build && pnpm start` with a seeded database and **two** restaurants. Remove `generateStaticParams` from the dish page. First test: open a dish on each restaurant. The package page follows in T-15, because opening it now would expose its wrong prices (ISS-25).
- **Depends on:** T-05
- **Size:** M
- **Risks:** slow or unreliable browser tests. Keep them to the main journeys.
- **Check:** `pnpm test:e2e` passes, and fails if you put `generateStaticParams` back.

### T-08 Keep restaurants' data apart

**Status:** done on 2026-12-24. `src/app/api/__tests__/isolation.test.ts` covers every id-based endpoint, and fails if a new one is not listed. On the old code it failed in four places: reading an order by its id and by its customer (ISS-11), and creating or editing a package with another restaurant's dish, which the review had missed. Both are fixed.

- **Covers:** ISS-11
- **Files:** `src/app/api/orders/route.ts`, a new two-restaurant test
- **Approach:** move the read side to `withVendor` and the scoped client. Add a test that signs in as restaurant A and asks every id-based endpoint for restaurant B's records.
- **Depends on:** T-03
- **Size:** M
- **Risks:** a customer's own order history uses this route. Cover it in the test.
- **Check:** `pnpm test -- isolation` passes. The same request returned another restaurant's order before the fix.

---

## Milestone 2: Blockers and security

**Done when** a customer can order, the restaurant can handle it, you can run the platform, and billing cannot be faked.

### Ordering

#### T-09 Fix ordering, confirmation and the false failures

**Status:** done on 2026-12-24. `e2e/ordering.spec.ts` covers the check, and fails on the old code. Asking the API client for the wrong shape no longer compiles. Three faults the review had missed are fixed too: an emptied cart sent the customer to the menu instead of the confirmation, the quick actions in the orders table sent a status the API refuses, and the order page always showed "Pending". The invented address, phone number and note are gone from the confirmation page only; the checkout steps still show them until ISS-04 is done.

- **Covers:** ISS-02, ISS-16, ISS-54
- **Files:** `src/hooks/mutations/use-order-mutations.ts`, `use-menu-mutations.ts`, `use-package-mutations.ts`, `src/hooks/queries/use-order-queries.ts`, `src/lib/api-client.ts`, `src/types/index.ts`, `src/components/checkout/order-confirmation.tsx`, `src/components/orders/order-history.tsx`
- **Approach:** correct each read and its type. Define each response type once and use it in the route and the hook, so TypeScript catches the next one. Use the database's uppercase values for the delivery type.
- **Depends on:** T-07
- **Size:** M
- **Risks:** `src/hooks/queries/use-cart-queries.ts:33` has the same fault but is unused. Delete it.
- **Check:** a browser test places an order, sees its number, and finds an empty cart. A delivery order shows the customer's own address, not a pickup address. A vendor changes a status and sees a success message.

#### T-10 Make a repeated order request harmless

**Status:** done on 2026-12-24. Adds the migration `20261224120000_order_checkout_key`. Five identical requests at once make one order. Placing an order now also respects read-only support sessions, which the review had missed.

- **Covers:** ISS-02
- **Files:** `prisma/schema.prisma` and a migration, `src/app/api/orders/route.ts`, `use-order-mutations.ts`
- **Approach:** the browser sends a one-time key with each checkout. Store it with a unique index per customer, and return the first order when the key repeats.
- **Depends on:** T-09
- **Size:** S
- **Risks:** the key must change after a success, or a second genuine order would be refused.
- **Check:** a test sends the same request twice and finds one order.

#### T-11 Stop the cart from doubling

**Status:** done on 2026-12-24. The guest copy in the browser is the signal, so no sign-in step has to announce itself, and it is removed before it is sent. If the server is down the copy is kept and tried again.

- **Covers:** ISS-03
- **Files:** `src/stores/cart-store.ts`, `src/stores/user-store.ts`, `src/components/cart/cart-provider.tsx`, `src/app/api/cart/sync/route.ts`
- **Approach:** the cart cannot tell a sign-in from a page load today, so have the sign-in step say so. Merge only then, then clear the guest copy. On any other load, use the server cart.
- **Depends on:** T-07
- **Size:** S
- **Risks:** losing a guest's cart at sign-in. Test that case too.
- **Check:** a browser test reloads the page five times and the quantity stays the same.

#### T-12 Make orders a complete record

**Status:** done on 2026-12-24. Adds the migration `20261224150000_order_snapshots`, tested on orders that existed before it. `src/app/api/orders/__tests__/order-record.test.ts` covers the check, and all of it fails on the old code. Two email faults are fixed too: the confirmation now lists the options and the delivery address, and "Ready" no longer tells a delivery customer to come and collect when the saved address is gone. Orders taken by the old version while this is being deployed get no address copy; running the last two statements of the migration again fills them in. Deleting a dish that has orders still fails (rest of ISS-35, after launch).

- **Covers:** ISS-14, ISS-15, part of ISS-35
- **Files:** `prisma/schema.prisma` and a migration, `src/app/api/orders/route.ts`, `src/components/admin/orders/order-details-view.tsx`, `prisma/seed.ts`
- **Approach:** copy the delivery address and dish name onto the order, and fill in existing orders in the migration. Option names are already stored, so the screen only has to read them. (That part was done with T-09.) Show the copies in admin, order history and emails.
- **Depends on:** T-09
- **Size:** M
- **Risks:** older orders whose address was already deleted stay blank.
- **Check:** place an order with options, then edit the address and rename the dish. The vendor still sees the original address, name and options.

#### T-13 Fix the dashboard and order cards

**Status:** done on 2026-12-24. `e2e/dashboard.spec.ts` covers the check, and fails on the old code. Once the page loaded it would have shown other wrong things, so these are fixed too: dish revenue was never sent, the percentages compared an all-time total with one month, the average counted unconfirmed orders, each customer had a random stock photo, and two buttons did nothing.

- **Covers:** ISS-17
- **Files:** `src/app/api/admin/dashboard/stats/route.ts`, `src/components/admin/orders/orders-stats.tsx`, the order statistics route
- **Approach:** return the standard response shape and use shared types.
- **Depends on:** T-09
- **Size:** S
- **Risks:** none
- **Check:** with 3 orders in the database, the dashboard loads and the first card shows 3.

#### T-14 Make dish availability work

**Status:** done on 2026-12-24. `e2e/menu.spec.ts` covers the check, and fails on the old code. `src/lib/menu-status.ts` now decides what can be ordered. Faults the review had missed, fixed here: both admin dish pages opened any restaurant's dish by its id, and did not check which restaurant the visitor belongs to; saving a dish erased its tags; "low stock" took a dish off sale; the category filter did nothing; the "Sold out" badge was unreadable; wide tables stretched the admin past the screen (ISS-56). Staff no longer see the add, edit and delete controls, which the server refuses them.

- **Covers:** ISS-53
- **Files:** `src/components/admin/menu/menu-items-table.tsx`, `src/hooks/mutations/use-menu-mutations.ts`, `src/types/index.ts`
- **Approach:** use the database's status values. Add a "sold out" switch to the list that sends only the status, so staff can use it.
- **Depends on:** T-09
- **Size:** S
- **Risks:** other screens may compare lowercase values. Changing the type makes TypeScript list them.
- **Check:** a browser test signs in as staff, marks a dish sold out, and a customer can no longer order it.

#### T-15 Hide what is not ready

**Status:** done on 2026-12-24. The switches are `ENABLE_PACKAGES`, `ENABLE_SUBSCRIPTIONS` and `ENABLE_CUSTOM_DOMAINS`, off unless set to `true` (`src/lib/launch.ts`). A browser test visits the platform's own page and 16 storefront and admin pages looking for a leftover link or mention. A second server runs the same build with everything on, and each restaurant's package page opens there with its own price. All five new browser tests fail on the old code. ISS-25, ISS-29, GAP-06 and GAP-15 are hidden, not fixed: read them before switching one on. The operator's own domain page has not been opened in a browser, because nobody can sign in there until T-17.

- **Covers:** ISS-01 (package page), ISS-18, ISS-25, GAP-06. Also contains ISS-29 and GAP-15.
- **Files:** navigation, home page, `src/app/packages/**`, `src/app/subscriptions/**`, `src/app/api/subscriptions/**`, the domain section and API in settings
- **Approach:** put packages, subscriptions and custom domains behind switches that are off, in the pages **and** the API. Remove `generateStaticParams` from the package page and make it read the database directly now, so it is correct when you switch it on.
- **Depends on:** D3, D7, T-07
- **Size:** M
- **Risks:** a leftover link. The browser test should look for them.
- **Check:** `/packages`, `/subscriptions` and `POST /api/subscriptions` return 404, and no page links to them. With the switch on, each restaurant's package page opens.

### Accounts and the platform console

#### T-16 Enforce disabled accounts and protect the platform admin

**Status:** done on 2026-12-24. Adds the migration `20261224180000_disabled_accounts`. No review by hand is needed: the audit log records who was switched off on purpose, so the migration carries exactly those accounts over. Tested on accounts that existed before it. `src/app/api/__tests__/disabled-accounts.test.ts` and `e2e/accounts.spec.ts` cover the check. On the old code a disabled member of staff could still read the restaurant's orders. Also fixed, because the switch lives there: a customer's page never opened (ISS-57), its two buttons did nothing, its totals counted only the last ten orders, and the edit form could not save a member of staff. The old `isVerified` column stays for one release, unread; drop it later. Disabling someone does not free their place in the plan's staff limit, but making them a customer does.

- **Covers:** ISS-12, ISS-13
- **Files:** `src/lib/auth.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/admin/users/route.ts`, `src/app/api/admin/users/[id]/route.ts`, `src/app/api/users/[id]/route.ts`, `prisma/schema.prisma` and a migration
- **Approach:** add a separate "disabled" date to accounts and set it from the admin screens. Do **not** enforce the existing `isVerified` flag: every customer who registers has it set to false. Refuse disabled accounts at sign-in and on every request. Hide `PLATFORM_ADMIN` accounts from all three restaurant endpoints and refuse changes to them.
- **Depends on:** T-08
- **Size:** M
- **Risks:** the old flag does not separate "disabled on purpose" from "registered normally". Review existing disabled staff by hand.
- **Check:** a newly registered customer can sign in. Disable a signed-in user and their next click signs them out. The default restaurant's owner gets a 404 for the platform admin's id.

#### T-17 Let the platform admin sign in

**Status:** done on 2026-12-24. `src/app/api/auth/__tests__/console-login.test.ts` and `e2e/console.spec.ts` cover the check, and the browser tests fail on the old code. The login route was only half of it: the console's home page sent everyone back to the login page whenever it was opened by its address, even with a valid session. Also added: a sign-out button, leaving the console when the account is disabled, and a correct address from `pnpm platform-admin:create`. Before using it, set `PLATFORM_ADMIN_HOST` and point that hostname at the deployment. Two things for T-18: the vendor list is still empty there (ISS-10), and "through vendor storefronts" on the home page adds different currencies together (`src/app/api/platform/metrics/route.ts`). An operator can still also sign in at the restaurant their account belongs to; consider refusing that once the console can do everything.

- **Covers:** ISS-09
- **Files:** `src/app/api/auth/login/route.ts`, `src/app/platform/login/page.tsx`
- **Approach:** on the platform host, look up `PLATFORM_ADMIN` accounts only. Keep the same lockout and rate limits.
- **Depends on:** T-16
- **Size:** S
- **Risks:** this is your most powerful login. Test that an owner is refused there.
- **Check:** a browser test signs in at `admin.platform.test` against a production build.

#### T-18 Make the console able to manage vendors

- **Covers:** ISS-10. Also fixes ISS-30 and ISS-46.
- **Files:** move `src/app/api/admin/vendors/**` to `src/app/api/platform/vendors/**`; `src/hooks/use-vendor.ts`, `src/components/platform/*.tsx`, `src/lib/platform-host.ts`, `middleware.ts`
- **Approach:** serve these only on the platform host, and answer unknown API paths there with 404, so a wrong address can no longer look like success. Accept an empty domain as "none", merge settings instead of replacing them, and drop the direct domain field. Ask for the owner's email and send an invitation.
- **Depends on:** T-17
- **Size:** M
- **Risks:** missed callers of the old path. Search for it and remove the old route.
- **Check:** in the console, list vendors, create one, change its plan, suspend it and restore it. Its tagline survives.

#### T-19 Close the small sign-in and script holes

- **Covers:** ISS-27, ISS-28, ISS-47 (Medium, included because they are small security fixes)
- **Files:** `src/components/auth/login-form.tsx`, the admin and platform login pages, `src/app/layout.tsx`
- **Approach:** accept only redirect paths on the same site, send staff to `/admin`, and escape `<` in structured data.
- **Depends on:** T-17
- **Size:** S
- **Risks:** none
- **Check:** `/auth/login?redirect=https://example.com` stays on your site. A restaurant named `</script><b>x` shows as text.

### Billing

#### T-20 Refuse the fake billing provider in production

- **Covers:** ISS-05
- **Files:** `src/lib/billing/index.ts`, `src/lib/billing/service.ts`, `src/app/api/billing/webhook/route.ts`
- **Approach:** in production without a Paystack key, billing is off and the webhook answers 503. Allow the fake only in development and tests.
- **Depends on:** T-03
- **Size:** S
- **Risks:** none
- **Check:** a test signs an event with the fake's secret in production mode. It gets 503 and the vendor does not change.

#### T-21 Make payment events reliable, and apply the plan

- **Covers:** ISS-06
- **Files:** `src/lib/billing/service.ts`, `provider.ts`, `paystack.ts`, `fake.ts`, `index.ts`, `src/app/api/admin/billing/checkout/route.ts`
- **Approach:** first make one test-mode checkout, to learn whether Paystack needs an `amount` and where the next payment date arrives. Then treat an event as done only when `processedAt` is set and there was no error. Return an error when confirmation fails, so Paystack retries. Match the provider's plan code to a plan and cycle, check the amount, and set both. Return the vendor to `/admin/settings`.
- **Depends on:** T-20. **You:** a Paystack test key
- **Size:** M
- **Risks:** events can arrive twice or out of order. Test both.
- **Check:** `pnpm test -- billing` covers: failure then retry activates the vendor; paying for Professional sets Professional; a wrong amount changes nothing.

#### T-22 Let Paystack and the scheduler reach the app

- **Covers:** ISS-21
- **Files:** `src/lib/platform-host.ts`, `DEPLOYMENT.md`
- **Approach:** allow `/api/billing/webhook` and `/api/cron/` on the platform host, and document that address.
- **Depends on:** T-20
- **Size:** S
- **Risks:** none; both check their own secret.
- **Check:** with `PLATFORM_MARKETING_HOST` set, an unsigned request to the webhook on the admin host gets 401 or 503, not a redirect.

---

## Milestone 3: Missing features

**Done when** a restaurant outside Canada can set itself up, get orders and be paid.

### T-23 Tax and fees per restaurant: data and server pricing

- **Covers:** ISS-04, GAP-11
- **Files:** `prisma/schema.prisma` and a migration, `src/lib/pricing.ts`, `src/lib/pricing-rates.ts`, `src/app/api/orders/route.ts`
- **Approach:** add tax rate and label, delivery fee, delivery and pickup switches, timezone, country and a payment note. The server prices from these. Existing restaurants keep today's values, so nothing visible changes yet.
- **Depends on:** D2, T-12
- **Size:** M
- **Risks:** a wrong default would change real prices. Test the existing restaurant's totals before and after.
- **Check:** a test prices the same basket for two restaurants with different settings and gets two correct totals.

### T-24 Cart and checkout show the restaurant's own totals

- **Covers:** ISS-04, GAP-11
- **Files:** `src/utils/index.ts`, `src/stores/cart-store.ts`, `src/components/cart/price-breakdown.tsx`, `src/components/checkout/checkout-flow.tsx`, `src/app/api/vendor/current/route.ts`, `src/lib/vendor-context.ts`, `src/types/index.ts`
- **Approach:** send the tax and fee settings with the restaurant's public details, and replace the shared constants in the browser.
- **Depends on:** T-23
- **Size:** M
- **Risks:** the cart and the server must agree to the cent. Use the same rounding function in both.
- **Check:** a browser test compares the total at checkout with the saved order, for both restaurants.

### T-25 Restaurants set their own tax, fees and hours

- **Covers:** GAP-11
- **Files:** `src/app/api/admin/vendor/route.ts`, `src/components/admin/settings/vendor-settings-form.tsx`, `src/components/admin/onboarding/setup-checklist.tsx`
- **Approach:** add the fields to settings and to the onboarding checklist. New restaurants start with no tax and delivery off, and cannot switch delivery on without a fee.
- **Depends on:** T-24
- **Size:** M
- **Risks:** an owner may enter 0.13 or 13. Label the field clearly and show an example total.
- **Check:** an owner sets 7.5% tax and a 1,500 naira fee, and the next order uses both.

### T-26 Checkout uses the restaurant's own details

- **Covers:** ISS-04, GAP-14. Also fixes ISS-50.
- **Files:** `src/components/checkout/*.tsx`, `src/components/profile/address-form.tsx`, `src/lib/validations.ts`, `src/lib/screen-reader.ts`, `prisma/schema.prisma` and a migration that makes the postal code optional
- **Approach:** remove the Toronto address, phone and fee. Require a postal code only where the country uses one. Show the payment note at checkout and on the confirmation page. Use the shared currency formatter.
- **Depends on:** T-25
- **Size:** M
- **Risks:** changing address rules must not break saved Canadian addresses.
- **Check:** a browser test completes a delivery order to Ikeja, Lagos in naira. `grep -rn "Toronto\|555-0123\|Main Street" src/components/checkout` prints nothing.

### T-27 Offer only times the kitchen is open

- **Covers:** GAP-11. Also fixes ISS-34.
- **Files:** `src/components/checkout/order-scheduling.tsx`, `src/lib/opening-hours.ts`, `src/app/api/orders/route.ts`
- **Approach:** build time slots from the restaurant's hours and timezone on the server. The order endpoint checks against the same function.
- **Depends on:** T-25
- **Size:** M
- **Risks:** hours that pass midnight, and clock changes. Test both.
- **Check:** an order for 03:00 is refused for a restaurant that opens at 11:00.

### T-28 Email that fails loudly and carries the restaurant's name

- **Covers:** ISS-19, ISS-20
- **Files:** `src/lib/notifications.ts`, `src/app/api/health/route.ts`
- **Approach:** in production a missing key is an error. Split the templates out and build them from the restaurant's name, colours, contact details and the order's currency. Remove the refund promise.
- **Depends on:** T-12
- **Size:** M
- **Risks:** text typed by restaurants must be escaped in the HTML.
- **Check:** a test renders every email for a second restaurant and finds no "Mina", "African" or `$`. Without a key, a production build logs an error.

### T-29 Tell the restaurant about new orders

- **Covers:** GAP-09
- **Files:** `src/lib/notifications.ts`, `src/app/api/orders/route.ts`, `src/hooks/queries/use-admin-queries.ts`, the orders page
- **Approach:** email the restaurant for each order. Refresh the list every 20 seconds, with a sound and a count in the page title. WhatsApp or SMS can come later.
- **Depends on:** T-28
- **Size:** M
- **Risks:** browsers block sound until the page has been clicked. Add an "enable sound" button.
- **Check:** place an order while the vendor's order page is open. It appears within 20 seconds, and the email is sent.

### T-30 Help stuck signups, and release unused names

- **Covers:** ISS-37 (Medium) and GAP-12, included because open signup depends on them
- **Files:** the signup page, `src/app/api/auth/verify-email/resend/route.ts`, `src/lib/billing/sweep.ts`
- **Approach:** show the existing "send again" action, and a way to correct the address, right after signup. The scheduled job releases stores that were not confirmed within 7 days.
- **Depends on:** T-28
- **Size:** S
- **Risks:** only delete stores that have never been confirmed and have no orders.
- **Check:** the second email's link works and the first one stops working. A store left for 8 days frees its name.

### T-31 Confirm email address changes

- **Covers:** ISS-32 (Medium, but password reset is unsafe without it)
- **Files:** `src/app/api/users/[id]/route.ts`, `src/app/api/admin/users/[id]/route.ts`, `src/lib/email-verification.ts`
- **Approach:** keep the old address until the new one is confirmed, and notify the old one. Owners can no longer edit other people's email.
- **Depends on:** T-28
- **Size:** S
- **Risks:** none
- **Check:** after a change request, signing in with the old address still works until the link is opened.

### T-32 Password reset

- **Covers:** GAP-10
- **Files:** new `/auth/forgot-password` and `/auth/reset-password` pages and routes, `src/lib/secure-tokens.ts`, `src/lib/notifications.ts`
- **Approach:** reuse the existing one-time token code with a one-hour life. Give the same answer whether or not the account exists. End all other sessions after a reset, which the app already supports through `passwordChangedAt`.
- **Depends on:** T-31
- **Size:** M
- **Risks:** the link must open on the right restaurant's address, because accounts belong to one restaurant.
- **Check:** a browser test resets a password. The old password, the old session and a second use of the link all fail.

### T-33 Warn restaurants before they are suspended

- **Covers:** GAP-13. Also fixes ISS-55.
- **Files:** `src/lib/billing/sweep.ts`, `src/lib/notifications.ts`, a small migration to record what was sent
- **Approach:** email 3 days and 1 day before a trial ends, when a payment fails, on suspension, and at 80% and 100% of the monthly order limit.
- **Depends on:** T-21, T-28
- **Size:** S
- **Risks:** the job runs often, so it must not send the same warning twice.
- **Check:** running the job twice on a trial that ends in 3 days sends one email.

### T-34 Terms and privacy

- **Covers:** GAP-05
- **Files:** new `/terms` and `/privacy` pages on both site types, `src/lib/platform-host.ts`, the signup and registration forms, a migration for the acceptance date. **You:** the text.
- **Approach:** link both from every footer and record acceptance at signup.
- **Depends on:** D1, D2
- **Size:** S
- **Risks:** the text needs someone qualified to review it.
- **Check:** both pages open on the marketing site and on a store, and signup cannot continue without agreeing.

### T-35 Remove Mina Kitchen from other restaurants' stores

- **Covers:** ISS-39 (Medium, but a white-label product cannot launch with it)
- **Files:** `src/lib/metadata.ts`, `src/lib/vendor-metadata.ts`, `src/app/layout.tsx`, `src/components/navigation/footer.tsx`, `src/app/menu/items/not-found.tsx`, `src/app/menu/items/[slug]/page.tsx`, `src/components/checkout/order-confirmation.tsx`, `src/components/subscriptions/subscription-manager.tsx`
- **Approach:** take each value from the restaurant, or leave it out. Build each page's canonical link from the restaurant's own address.
- **Depends on:** T-07
- **Size:** S
- **Risks:** none
- **Check:** a browser test visits every public page of the second restaurant and finds no "Mina", "Adebayo" or "African".

---

## Milestone 4: Deployment and operations

**Done when** you can release, notice a problem, and recover from it.

### T-36 Domain, wildcard addresses and the platform's name

- **Covers:** GAP-19. Also fixes ISS-38 and ISS-40.
- **Files:** `src/components/auth/vendor-signup-form.tsx`, `src/app/for-restaurants/page.tsx`, `src/lib/platform-host.ts`, `src/app/layout.tsx`, `src/app/api/contact/route.ts`. **You:** buy the domain and set its DNS.
- **Approach:** set the main domain, `*.` and `admin.` in Vercel. Replace every written `minakitchen.ca` with one setting. Unknown store addresses show a 404. `www` goes to the marketing site, whose contact form writes to a platform inbox.
- **Depends on:** D1, T-06, T-22
- **Size:** M
- **Risks:** DNS changes can take a day or two. Start early.
- **Check:** a store created through signup opens over HTTPS straight away, and `https://no-such-store.<domain>` returns 404.

### T-37 Verified email sending (You)

- **Covers:** GAP-27
- **Where:** Resend and DNS settings
- **Approach:** verify the platform's domain in Resend and set `RESEND_FROM_EMAIL`. Send with the restaurant's name and the platform's address, and point replies at the restaurant.
- **Depends on:** T-28, T-36
- **Size:** S
- **Risks:** a new domain has no reputation, so watch for spam filtering.
- **Check:** a verification email reaches Gmail and Outlook inboxes and passes SPF and DKIM.

### T-38 Check settings before release, and set up shared rate limits

- **Covers:** GAP-25, GAP-26
- **Files:** a new `src/lib/env.ts`, the release script from T-04, `instrumentation.ts`, `src/app/api/health/route.ts`, `.env.example`. **You:** create the Upstash database.
- **Approach:** make the production **build** fail with a clear list if a required setting is missing. A check only at startup is too late: the release succeeds and every page returns 500.
- **Depends on:** T-06, T-20, T-28
- **Size:** S
- **Risks:** too strict a check could block a release. Try it on staging first.
- **Check:** removing `RESEND_API_KEY` on staging stops the deployment with a message that names it. `/api/health` reports `redis`.

### T-39 Schedule the billing sweep

- **Covers:** GAP-22
- **Files:** a new `vercel.json`, `DEPLOYMENT.md`. **You:** set `CRON_SECRET`.
- **Approach:** run it hourly on a paid plan. On the free plan it can only run daily. Vercel now describes Cron Jobs as a legacy feature and is moving to Schedules, so check which one your project offers. Report a failed run as an error.
- **Depends on:** D5, T-06, T-22
- **Size:** S
- **Risks:** Vercel calls the job on the deployment's own address and does not follow redirects. Check the first run in the logs.
- **Check:** a test store whose trial has ended is suspended by the next run.

### T-40 Report errors and alert someone

- **Covers:** GAP-23
- **Files:** `src/lib/logger.ts`, `src/lib/request-context.ts`, the API routes that only print errors, Sentry settings
- **Approach:** make `logger.error` report to Sentry and replace `console.error` in API routes. Add a request id. Keep business events such as "order created" in production. **You:** set up an uptime check on `/api/health` and choose who is alerted.
- **Depends on:** T-06
- **Size:** M
- **Risks:** personal data in error reports. Send ids only.
- **Check:** a forced failure on staging appears in Sentry with a request id and sends an alert.

### T-41 Practise a restore

- **Covers:** GAP-24
- **Files:** a section in the runbook. **You:** choose Neon's history period.
- **Approach:** write down the retention period, add a weekly copy outside Neon, and restore once into a new Neon branch.
- **Depends on:** T-04
- **Size:** S
- **Risks:** the outside copy holds personal data, so it must be encrypted and private.
- **Check:** row counts in the restored branch match the original, and the runbook states how long it took.

### T-42 Write the runbook and correct the guides

- **Covers:** GAP-28. Also fixes ISS-52, except the old database file.
- **Files:** a new `docs/RUNBOOK.md`, `DEPLOYMENT.md`, `README.md`
- **Approach:** short steps for releasing, undoing a release, restoring, changing a leaked secret, suspending a store and replying to a data request.
- **Depends on:** T-36 to T-41
- **Size:** S
- **Risks:** none
- **Check:** someone who has not done it before can undo a staging release using only the runbook.

### T-43 Test payments with Paystack's test mode

- **Covers:** ISS-06, ISS-21 (final proof against the real service)
- **Files:** none expected. **You:** a Paystack test account with the six plans.
- **Approach:** on staging, subscribe, fail a renewal, recover, and cancel.
- **Depends on:** T-21, T-22, T-39
- **Size:** S
- **Risks:** real events may differ from what the code assumes. This is where that shows.
- **Check:** each step appears in the vendor's billing page and in the audit log with the right plan.

### T-44 Pilot, then open signup

- **Covers:** the launch itself
- **Approach:** start production on its clean database. Invite two or three restaurants, watch every order for two weeks, fix what they hit, then open signup.
- **Depends on:** D6 and every task above
- **Size:** M
- **Risks:** real customers. Keep each restaurant's phone number at hand.
- **Check:** two weeks with no lost, duplicated or wrongly priced order.

---

## Coverage

Every Blocker, High issue and launch gap, and where it is handled:

| Item   | Task             | Item   | Task       | Item   | Task                   |
| ------ | ---------------- | ------ | ---------- | ------ | ---------------------- |
| ISS-01 | T-07, T-15       | ISS-16 | T-09       | GAP-10 | T-32                   |
| ISS-02 | T-09, T-10       | ISS-17 | T-13       | GAP-11 | T-23, T-24, T-25, T-27 |
| ISS-03 | T-11             | ISS-18 | T-15       | GAP-13 | T-33                   |
| ISS-04 | T-23, T-24, T-26 | ISS-19 | T-28       | GAP-14 | T-26                   |
| ISS-05 | T-20             | ISS-20 | T-28       | GAP-19 | T-36                   |
| ISS-06 | T-21, T-43       | ISS-21 | T-22, T-43 | GAP-20 | T-04                   |
| ISS-07 | T-05             | ISS-22 | T-01, T-06 | GAP-21 | T-07                   |
| ISS-08 | T-01, T-02       | ISS-23 | T-04, T-06 | GAP-22 | T-39                   |
| ISS-09 | T-17             | ISS-24 | T-03       | GAP-23 | T-40                   |
| ISS-10 | T-18             | ISS-25 | T-15       | GAP-24 | T-41                   |
| ISS-11 | T-08             | ISS-53 | T-14       | GAP-25 | T-38                   |
| ISS-12 | T-16             | ISS-54 | T-09       | GAP-26 | T-38                   |
| ISS-13 | T-16             | GAP-05 | T-34       | GAP-27 | T-37                   |
| ISS-14 | T-12             | GAP-06 | T-15       | GAP-28 | T-42                   |
| ISS-15 | T-12             | GAP-09 | T-29       |        |                        |

## Backlog

These can wait until after launch. The first group is worth doing during the pilot.

| When           | Items                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| During pilot   | ISS-26 support sessions · ISS-33 order status rules · ISS-36 invitations before publishing · ISS-41 uploads · ISS-42 shared rate limits · ISS-43 images from other sites                                                                                                                                                                                                                     |
| After launch   | ISS-31 deleting vendors · ISS-35 deleting dishes · ISS-44 wider test cover · ISS-45 other dependencies · ISS-48 lockout abuse · ISS-49 middleware skips · ISS-51 seed script · ISS-52 old database file · GAP-03 notification records · GAP-07 contact messages · GAP-16 pause and delivery area · GAP-17 cancellations · GAP-18 closing accounts · GAP-29 content policy · GAP-30 load test |
| If you want it | GAP-01 tips · GAP-15 and ISS-29 custom domains · packages and subscriptions (D3)                                                                                                                                                                                                                                                                                                             |
| Delete         | GAP-02 mock report · GAP-04 leftover endpoints · GAP-08 dead links                                                                                                                                                                                                                                                                                                                           |

## Start here

**T-01**, today: it is yours, and it closes a public hole in the deployed test site. In code, start with **T-02** and **T-03**; they do not depend on each other or on any decision.
