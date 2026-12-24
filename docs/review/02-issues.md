# Mina Kitchen: issues

Phase 2 of the production-readiness review. Reviewed at commit `0a27848` on branch `multi-vendors`, on 2026-12-24.

This list judges the code against your stated goal: an open platform where any restaurant can sign up and get its own storefront and admin. What is missing altogether is in `03-gaps.md`.

## How to read this

**Severity**

| Level   | Meaning                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------ |
| Blocker | A core task fails, money or accounts are exposed, or the platform cannot be run. Fix before any launch |
| High    | Serious harm or a broken main feature. Fix before launch                                               |
| Medium  | Real defect with limited reach or a workaround                                                         |
| Low     | Small or unlikely                                                                                      |

**Status**

- **CONFIRMED (run)**: I reproduced it against a production build with a throwaway database.
- **CONFIRMED (code)**: I traced it in the code but did not run it.
- **SUSPECTED**: I have a reason to believe it, and I say what would confirm it.

**Known issues.** The code has one production `TODO` (tips, `src/app/api/orders/route.ts:262`) and nine tests marked as quarantined (ISS-44). The unticked items in `docs/PHASE_4_SUPER_ADMIN_DASHBOARD.md:284-291` are feature ideas. I could not read the GitHub issue tracker. Everything below is new unless it says otherwise.

**Second review.** A separate reviewer, who had not seen my reasoning, checked every Blocker and High finding against the code and a running build. None was false. Its corrections are included here, and I reproduced the important ones myself.

## Summary

| ID     | Severity | Issue                                                                   | Status           |
| ------ | -------- | ----------------------------------------------------------------------- | ---------------- |
| ISS-01 | Blocker  | Dish and package pages return 500 in production                         | CONFIRMED (run)  |
| ISS-02 | Blocker  | Orders are saved, but the customer is told they failed                  | CONFIRMED (run)  |
| ISS-03 | Blocker  | A signed-in cart doubles on every page load                             | CONFIRMED (run)  |
| ISS-04 | Blocker  | Checkout is built for one restaurant in Toronto                         | CONFIRMED (run)  |
| ISS-05 | Blocker  | Anyone can forge billing events while Paystack is not configured        | CONFIRMED (run)  |
| ISS-06 | Blocker  | Paying does not change the plan, and some payments are lost             | CONFIRMED (run)  |
| ISS-07 | Blocker  | Next.js and sharp have critical security advisories                     | CONFIRMED (code) |
| ISS-08 | Blocker  | Working owner credentials are printed on the login pages                | CONFIRMED (run)  |
| ISS-09 | Blocker  | The platform admin cannot sign in on the platform host                  | CONFIRMED (run)  |
| ISS-10 | Blocker  | The platform console cannot list, create or edit vendors                | CONFIRMED (run)  |
| ISS-11 | High     | A vendor owner can read another vendor's orders                         | CONFIRMED (run)  |
| ISS-12 | High     | Disabling an account has no effect                                      | CONFIRMED (run)  |
| ISS-13 | High     | A vendor owner can rename or demote the platform admin                  | CONFIRMED (run)  |
| ISS-14 | High     | An order loses its delivery address when the customer edits it          | CONFIRMED (run)  |
| ISS-15 | High     | The kitchen cannot see which options the customer chose                 | CONFIRMED (run)  |
| ISS-16 | High     | Vendor actions save, then report failure                                | CONFIRMED (run)  |
| ISS-17 | High     | The vendor dashboard fails to load and order cards show zero            | CONFIRMED (run)  |
| ISS-18 | High     | Package pages load from one fixed host for every vendor                 | CONFIRMED (run)  |
| ISS-19 | High     | Every vendor's customers get Mina's Kitchen emails                      | CONFIRMED (code) |
| ISS-20 | High     | Email that was never sent is reported as sent                           | CONFIRMED (run)  |
| ISS-21 | High     | The marketing host redirects Paystack and the scheduler                 | CONFIRMED (run)  |
| ISS-22 | High     | The deployed `main` branch has a built-in signing secret                | SUSPECTED        |
| ISS-23 | High     | The path to migrate the Neon database is unsafe                         | SUSPECTED        |
| ISS-24 | High     | CI cannot pass                                                          | CONFIRMED (run)  |
| ISS-25 | High     | A package is charged as separate dishes, not at its own price           | CONFIRMED (code) |
| ISS-53 | High     | Dishes cannot be switched off from the menu list, or sold out by staff  | CONFIRMED (run)  |
| ISS-54 | High     | Delivery orders are shown to customers as pickup                        | CONFIRMED (code) |
| ISS-57 | High     | A customer's page in the admin never opens                              | CONFIRMED (run)  |
| ISS-26 | Medium   | Support sessions cannot open the vendor admin, or be ended              | CONFIRMED (run)  |
| ISS-27 | Medium   | Login sends users to any address in the link                            | CONFIRMED (run)  |
| ISS-28 | Medium   | Vendor text can inject script into the storefront                       | CONFIRMED (run)  |
| ISS-29 | Medium   | Custom domain claims can block or break a domain                        | CONFIRMED (run)  |
| ISS-30 | Medium   | Platform edits can wipe a vendor's settings and skip domain checks      | CONFIRMED (run)  |
| ISS-31 | Medium   | Deleting a vendor destroys its orders and invoices                      | CONFIRMED (code) |
| ISS-32 | Medium   | Email addresses change without confirmation                             | CONFIRMED (run)  |
| ISS-33 | Medium   | A single order can move to any status                                   | CONFIRMED (run)  |
| ISS-34 | Medium   | Orders can be scheduled when the kitchen is closed, or on the wrong day | CONFIRMED (run)  |
| ISS-35 | Medium   | A dish with orders cannot be deleted, and renames rewrite old orders    | CONFIRMED (run)  |
| ISS-36 | Medium   | Staff invitations fail until the store is published                     | CONFIRMED (run)  |
| ISS-37 | Medium   | Unconfirmed signups hold a store address forever                        | CONFIRMED (run)  |
| ISS-38 | Medium   | Unknown addresses show an empty Mina Kitchen site                       | CONFIRMED (run)  |
| ISS-39 | Medium   | Mina Kitchen branding appears on other storefronts                      | CONFIRMED (run)  |
| ISS-40 | Medium   | The marketing site's contact form always fails                          | CONFIRMED (run)  |
| ISS-41 | Medium   | Upload endpoints skip the usual protections and crop every image        | CONFIRMED (code) |
| ISS-42 | Medium   | Unrelated endpoints share one rate limit                                | CONFIRMED (code) |
| ISS-43 | Medium   | Vendor images from other sites do not load                              | CONFIRMED (run)  |
| ISS-44 | Medium   | Tests do not cover the browser code that is broken                      | CONFIRMED (run)  |
| ISS-45 | Medium   | Other dependencies have known vulnerabilities                           | CONFIRMED (code) |
| ISS-46 | Medium   | Vendors created by the platform have no owner                           | CONFIRMED (code) |
| ISS-47 | Medium   | Staff land on the storefront after signing in                           | CONFIRMED (code) |
| ISS-55 | Medium   | A store silently stops taking orders at its monthly limit               | CONFIRMED (run)  |
| ISS-48 | Low      | Anyone can lock an owner out for 15 minutes                             | CONFIRMED (code) |
| ISS-49 | Low      | Some paths skip middleware and trust a client header                    | SUSPECTED        |
| ISS-50 | Low      | Hardcoded dollar signs remain                                           | CONFIRMED (code) |
| ISS-51 | Low      | The seed script cannot be run twice                                     | CONFIRMED (run)  |
| ISS-52 | Low      | An old database file and stale guides are in the repository             | CONFIRMED (code) |
| ISS-56 | Low      | The order list is wider than a laptop screen                            | CONFIRMED (run)  |

Totals: 10 Blocker, 18 High, 23 Medium, 6 Low. ISS-53 to ISS-55 were added during the final check ISS-56 during T-13 and ISS-57 during T-15, so their numbers are out of order.

---

## Blockers

### ISS-01 Dish and package pages return 500 in production

- **Status:** CONFIRMED (run), on two vendors. The same pages return 200 in development.
- **Evidence:** both pages export an empty `generateStaticParams` (`src/app/menu/items/[slug]/page.tsx:186`, `src/app/packages/[slug]/page.tsx:120`). The server log shows `DYNAMIC_SERVER_USAGE`.
- **Impact:** customers cannot open any dish or package. Shared links and search results fail.
- **Root cause:** the empty list makes Next.js treat the pages as static, and they then read request headers to find the vendor.
- **Fix:** remove `generateStaticParams` from both pages so they render per request. Add a production-build check to CI, because development hides this.

### ISS-02 Orders are saved, but the customer is told they failed

- **Status:** CONFIRMED (run), 4 of 4 attempts.
- **Evidence:** `apiPost` already returns the inner `data` (`src/lib/api-client.ts:105`). The order hook reads `.data` again and throws (`src/hooks/mutations/use-order-mutations.ts:51,55`). The confirmation page has a similar fault: `useOrder` reads `data.order` (`src/hooks/queries/use-order-queries.ts:44`), but the API returns the order itself (`src/app/api/orders/route.ts:539`).
- **Impact:** the cart stays full and the button stays live, so each retry creates another real order. The restaurant cooks duplicates.
- **Root cause:** the hooks pass the wrong type to the API client, so TypeScript accepts the mistake.
- **Fix:** correct the types and the reads in both hooks. Add a one-time key to order creation so a retry cannot create a second order.

### ISS-03 A signed-in cart doubles on every page load

- **Status:** CONFIRMED (run): 1, 2, 4, 8, 16, 32, up to the cap of 50.
- **Evidence:** on load, the client sends its saved copy of the cart to the sync endpoint (`src/stores/cart-store.ts:479-480`). The endpoint adds those quantities to the same cart (`src/app/api/cart/sync/route.ts:113-118`).
- **Impact:** customers are charged for food they did not choose.
- **Root cause:** a merge meant for the moment a guest signs in runs on every page load.
- **Fix:** merge only at sign-in. On an ordinary load, fetch the server cart and use it.

### ISS-04 Checkout is built for one restaurant in Toronto

- **Status:** CONFIRMED (run).
- **Evidence:**
  - A Lagos delivery address is rejected with "Invalid Canadian postal code" (`src/lib/validations.ts:49-54`, `src/components/checkout/address-form.tsx:105-110`, `src/components/profile/address-form.tsx:39-44`).
  - Every vendor's checkout shows the same Toronto address and phone number (`src/components/checkout/delivery-selection.tsx:100-102`, `order-summary.tsx:209-210`, `order-confirmation.tsx:223-227,424-428`).
  - Every order is taxed at Ontario's 13% and charged a 5.99 delivery fee (`src/lib/pricing-rates.ts:17,19`). The delivery screen says $3.99 (`delivery-selection.tsx:25`).
- **Impact:** delivery is impossible outside Canada. Pickup customers are sent to an address that does not exist. Restaurants collect the wrong tax.
- **Root cause:** the original restaurant's details were never moved into per-vendor settings.
- **Fix:** store tax, delivery fee, pickup address, phone and hours per vendor, and read them on the server and in checkout. Make the address format depend on the country. Decision D2 in the plan covers who sets the tax.

### ISS-05 Anyone can forge billing events while Paystack is not configured

- **Status:** CONFIRMED (run) on a production build with no Paystack key.
- **Evidence:** with no key, the app falls back to a fake provider (`src/lib/billing/index.ts:24-27`) whose signing secret is a constant in the source (`src/lib/billing/fake.ts:32`). The webhook route accepts it (`src/app/api/billing/webhook/route.ts:24`). I signed three requests with that constant. They moved a vendor to `ACTIVE`, then to `PAST_DUE`, then set a cancellation date in the past. The vendor id they need is public (`GET /api/vendor/current`).
- **Impact:** anyone can activate their own store for free, or get a competitor suspended at the next billing sweep.
- **Root cause:** a test double is used as the production default.
- **Fix:** in production, refuse webhooks unless a real provider is configured. Never load the fake outside tests and development.

### ISS-06 Paying does not change the plan, and some payments are lost

- **Status:** CONFIRMED (run) with the billing service and a stand-in provider. Not tested against Paystack itself.
- **Evidence:**
  - After a successful payment the vendor became `ACTIVE`, but `plan` and `billingCycle` did not change. Nothing in `src/lib/billing/service.ts:196-276` sets them, and checkout does not send the chosen plan to the provider (`src/lib/billing/paystack.ts:129-133`).
  - The event is recorded before it is applied (`service.ts:84-99`). When the provider lookup failed, the retry was dropped as a duplicate and the vendor was never activated.
  - A lookup that returns nothing is answered with 200 (`service.ts:206-215`), so Paystack does not retry at all.
  - The amount paid is not compared with the plan's price.
  - **SUSPECTED:** checkout may be refused altogether. The request sends a plan but no `amount` (`paystack.ts:125-134`). Paystack's documentation says the plan's price replaces the amount, but also lists the amount as required. One call in test mode would settle it.
  - After paying, the vendor is sent to `/admin/settings/billing`, which is a 404 (`src/app/api/admin/billing/checkout/route.ts:84`).
- **Impact:** a vendor pays for Professional and keeps Starter limits, or pays and is later suspended.
- **Root cause:** the link between a payment and a plan was never built, and "seen" is treated as "done".
- **Fix:** work out the plan from the provider's plan code. Treat an event as a duplicate only once it has been applied. Return an error when confirmation fails so the provider retries. Correct the return address.

### ISS-07 Next.js and sharp have critical security advisories

- **Status:** CONFIRMED (code): the affected versions are installed. I did not attempt an exploit.
- **Evidence:** `pnpm audit --prod` reports 6 critical and 59 high advisories. `next` 16.1.1 has 4 critical (remote code execution) and 15 high, including middleware bypasses, all fixed in 16.4.1. Four moderate ones need 16.4.5, including a way around the SVG block that `next.config.ts` relies on. `sharp` 0.34.5 has 3 high, fixed in 0.35.5. [Next.js published the fixes on 14 October 2026](https://nextjs.org/blog/nextjs-security-update-october-14-2026).
- **Impact:** possible server takeover. A middleware bypass also matters here because middleware separates the three sites.
- **Exposure:** of the four critical ones, one affects Windows servers only and one needs `use cache`, which this project does not use. The other two are in image handling. Vercel may shield those two through its own image service; I could not confirm that. The upload route also runs `sharp` directly on uploaded files (`src/app/api/admin/upload/image/route.ts:41`).
- **Root cause:** dependencies have not been updated since the project paused.
- **Fix:** upgrade `next` to at least 16.4.5 and `sharp` to at least 0.35.5, then rerun the full checks.

### ISS-08 Working owner credentials are printed on the login pages

- **Status:** CONFIRMED (run) in a production build. Whether they work on your Neon database is SUSPECTED; try them on the deployed site to confirm.
- **Evidence:** `src/components/auth/login-form.tsx:162-172` and `src/app/admin/login/page.tsx:66-71` show the seeded customer and owner logins, and so does `DEPLOYMENT.md:324-325`. The seed script creates those accounts, and the upgrade from `main` keeps them.
- **Impact:** anyone can sign in as the default restaurant's owner. Combined with ISS-11 and ISS-13, that reaches other vendors' orders and the platform admin account.
- **Root cause:** demo help text shipped as product text.
- **Fix:** delete the text. Make the seed refuse to run in production. Change or remove both accounts in Neon.

### ISS-09 The platform admin cannot sign in on the platform host

- **Status:** CONFIRMED (run). It works on `admin.localhost`, which hides the problem in development.
- **Evidence:** the login route needs a restaurant for the hostname and answers 404 "Store not found" (`src/app/api/auth/login/route.ts:67-73`). `admin.<your domain>` is not a restaurant.
- **Impact:** nobody can operate the platform.
- **Root cause:** there is one login route, and it assumes every host is a vendor.
- **Fix:** on the platform host, look up `PLATFORM_ADMIN` accounts directly and accept no other role.

### ISS-10 The platform console cannot list, create or edit vendors

- **Status:** CONFIRMED (run).
- **Evidence:**
  - The console calls `/api/admin/vendors` (`src/hooks/use-vendor.ts:68`, `src/components/platform/vendor-form-dialog.tsx:112-113`, `toggle-status-dialog.tsx:45`, `delete-vendor-dialog.tsx:37`). The platform host does not allow that path (`src/lib/platform-host.ts:135-145`), so each call is redirected to `/platform`.
  - The redirect ends in a normal page with status 200, and the dialogs check only for that. **The console reports success when nothing was saved.** Creating a vendor this way left no record.
  - Even where the path is reachable, the form sends an empty `customDomain`, and the API rejects it with 400 (`src/app/api/admin/vendors/route.ts:27-33`).
- **Impact:** the operator cannot suspend a bad vendor or fix an account without editing the database.
- **Root cause:** the console moved to its own host, but its API did not.
- **Fix:** move these endpoints under `/api/platform/vendors`. Treat an empty domain as "none". On the platform host, answer unknown API paths with 404 instead of a redirect.

---

## High

### ISS-11 A vendor owner can read another vendor's orders

- **Status:** CONFIRMED (run).
- **Evidence:** `GET /api/orders` looks orders up by id, or by customer id, without the vendor (`src/app/api/orders/route.ts:498,587`). It then lets any `VENDOR_OWNER` through (`:526-527,566-568`).
- **Impact:** exposes customers' names, emails, phone numbers and addresses across restaurants. The caller needs a valid id, which limits casual abuse. Because signup is open, anyone can become an owner.
- **Root cause:** this older route does its own checks instead of using `withVendor`.
- **Fix:** move it to `withVendor` and the vendor-scoped database client. Add a two-vendor test.

### ISS-12 Disabling an account has no effect

- **Status:** CONFIRMED (run). A disabled customer kept their session, signed in again and placed an order.
- **Evidence:** the admin sets `isVerified` to false (`src/app/api/admin/users/[id]/route.ts:233-238`). Neither the login route nor `getAuthUser` (`src/lib/auth.ts:107-121`) reads it.
- **Impact:** a dismissed employee keeps full access.
- **Root cause:** the flag was renamed in meaning but never enforced.
- **Fix:** checking the flag alone would **lock out every customer who registered themselves**: registration never sets it, and it defaults to false (`src/app/api/auth/register/route.ts:82-89`, `prisma/schema.prisma:162`). Add a separate "disabled" field, or set the flag at registration and correct existing accounts. Then check it at sign-in, on every request, and in the support-session lookup (`src/lib/auth.ts:187-196`).

### ISS-13 A vendor owner can rename or demote the platform admin

- **Status:** CONFIRMED (run). The default restaurant's owner changed the platform admin's email and then set the account to `CUSTOMER`.
- **Evidence:** the update finds any user in the same vendor and checks nothing about their current role (`src/app/api/admin/users/[id]/route.ts:94-151`). The bulk update (`src/app/api/admin/users/route.ts:210-215`) and the profile route (`src/app/api/users/[id]/route.ts:26-77`) have the same gap. Platform admins must belong to a vendor, normally the default one (`DEPLOYMENT.md:124`), so they also appear in that owner's customer list.
- **Impact:** the owner of one restaurant can lock out the platform operator. Once password reset exists, changing the email would also let them take the account over.
- **Root cause:** a platform-wide account is stored as an ordinary member of one vendor.
- **Fix:** hide `PLATFORM_ADMIN` accounts from vendor user endpoints and refuse changes to them. Longer term, let platform admins exist without a vendor.

### ISS-14 An order loses its delivery address when the customer edits it

- **Status:** CONFIRMED (run). After an edit, the vendor saw the new street on the existing order. After a delete, the vendor saw no address.
- **Evidence:** `Order` stores only a link to the customer's address book (`prisma/schema.prisma:420-421`).
- **Impact:** drivers go to the wrong place or have no address, and past orders are no longer a true record.
- **Root cause:** prices and currency are copied onto the order, but the address is not.
- **Fix:** copy the address onto the order when it is placed, fill it in for existing orders, and show the copy everywhere.

### ISS-15 The kitchen cannot see which options the customer chose

- **Status:** CONFIRMED (run). The order screen showed "Customizations: / :".
- **Evidence:** orders store `customizationName` and `optionNames` (`src/lib/pricing.ts:269-274`). The screen reads `name` and `value` (`src/components/admin/orders/order-details-view.tsx:132-140,301-305`). Seeded demo orders use the old shape, so the screen looks right in a demo.
- **Impact:** the wrong food is cooked, and an allergy-related choice can be missed.
- **Root cause:** the stored format changed and the screen did not.
- **Fix:** read the stored names, and use one shared type on both sides. Update the seed data. No database change is needed.

### ISS-16 Vendor actions save, then report failure

- **Status:** CONFIRMED (run) for order status; CONFIRMED (code) for the others.
- **Evidence:** the double read from ISS-02 also appears in `src/hooks/mutations/use-order-mutations.ts:126,181`, `use-menu-mutations.ts:150` and `use-package-mutations.ts:157`.
- **Impact:** staff believe nothing happened and repeat the action.
- **Root cause:** same as ISS-02.
- **Fix:** correct each read and its type. One pull request with ISS-02 is reasonable.

### ISS-17 The vendor dashboard fails to load and order cards show zero

- **Status:** CONFIRMED (run).
- **Evidence:** the statistics endpoint leaves out the `success` flag (`src/app/api/admin/dashboard/stats/route.ts:273`) that the client requires (`src/lib/api-client.ts:48`). Separately, the order cards read `total`, `pending` and `delivered` (`src/components/admin/orders/orders-stats.tsx:48,57,75`), but the API sends `totalOrders`, `pendingOrders` and `completedOrders`.
- **Impact:** the first screen an owner sees is an error, and three of the four cards on the next one are wrong.
- **Root cause:** no shared type between the API and the screen.
- **Fix:** return the standard shape and share the types.

### ISS-18 Package pages load from one fixed host for every vendor

- **Status:** CONFIRMED (run). A second vendor's package returned 404.
- **Evidence:** the page fetches from `NEXT_PUBLIC_BASE_URL` (`src/app/packages/[slug]/page.tsx:44,64`) and uses the same value for its canonical link (`:145`).
- **Impact:** only one vendor's packages can ever work. ISS-01 hides this today.
- **Root cause:** left over from the single-restaurant version.
- **Fix:** query the database directly with the vendor-scoped client, as the dish page does.

### ISS-19 Every vendor's customers get Mina's Kitchen emails

- **Status:** CONFIRMED (code).
- **Evidence:** order emails hardcode the name, "Authentic African Cuisine" and a `$` total (`src/lib/notifications.ts:386-410,544-578`). The cancellation email promises a refund in 3-5 business days (`:353`), although the platform never handles diners' money.
- **Impact:** customers of other restaurants get mail from a business they do not know, with the wrong currency and a promise nobody made.
- **Root cause:** the templates were written before there were other vendors.
- **Fix:** build templates from the vendor's name, colours, contact details and the order's currency. Remove the refund line.

### ISS-20 Email that was never sent is reported as sent

- **Status:** CONFIRMED (run). Signup said "check your email" with no mail provider set.
- **Evidence:** without `RESEND_API_KEY`, `sendEmail` returns `true` (`src/lib/notifications.ts:55-65`). The only trace is `logger.info`, which is dropped in production (`src/lib/logger.ts`).
- **Impact:** new vendors never receive their link and cannot start, and no one is alerted.
- **Root cause:** a development convenience has no production guard.
- **Fix:** in production, treat a missing key as an error, log it, and show it in `/api/health`.

### ISS-21 The marketing host redirects Paystack and the scheduler

- **Status:** CONFIRMED (run) with `PLATFORM_MARKETING_HOST` set. Both requests got a 307 to `/`. Vercel's own cron may avoid this, because a `*.vercel.app` address was not redirected.
- **Evidence:** the allowed paths leave out `/api/billing/webhook` and `/api/cron` (`src/lib/platform-host.ts:103-116`). The platform host leaves them out too (`:135-145`). `DEPLOYMENT.md:458` tells you to give Paystack `https://<your-domain>/api/billing/webhook`.
- **Impact:** once the marketing site is switched on, payments stop being recorded.
- **Root cause:** the allow-list covers pages for people, not calls from other systems.
- **Fix:** allow both paths on the platform host and use that address in Paystack and the scheduler. Correct `DEPLOYMENT.md`.

### ISS-22 The deployed `main` branch has a built-in signing secret

- **Status:** SUSPECTED. The code is certain; the exposure depends on your settings. Check that `JWT_SECRET` is set in Vercel's production environment.
- **Evidence:** on `origin/main` (`5f36459`), sign-in falls back to a constant when the variable is missing (`src/lib/auth.ts:5`, `src/app/api/auth/login/route.ts:13`, `src/proxy.ts:6`).
- **Impact:** if it is unset, anyone who has seen the code can create an admin session on the deployed site.
- **Root cause:** a convenience default. The `multi-vendors` branch already refuses to start without a secret.
- **Fix:** set a new secret in Vercel now, then deploy the branch.

### ISS-23 The path to migrate the Neon database is unsafe

- **Status:** SUSPECTED for your environment; the mechanics are CONFIRMED (run) in a rehearsal.
- **Evidence:**
  - **Good news:** I loaded `main` with its seed data and applied the 19 newer migrations. They succeeded, with the same users, orders, dishes and order total afterwards.
  - If the database was created with `prisma db push`, the same step fails with `P3005` and needs a baseline first. `main` does not run migrations when it builds, so this is possible. The presence of a `_prisma_migrations` table in Neon would settle it.
  - `vercel-build` applies migrations on every build (`package.json:8`). If preview builds share the production `DATABASE_URL`, opening a pull request changes the production database.
- **Impact:** a failed deployment, or an untested schema change in production.
- **Root cause:** migrations are tied to the build rather than to a release.
- **Fix:** give previews their own Neon branch, migrate only on production releases, take a snapshot first, and rehearse on a Neon branch.

### ISS-24 CI cannot pass

- **Status:** CONFIRMED (run) for the type-check; SUSPECTED for the setup step.
- **Evidence:** `pnpm type-check:test`, which CI runs (`.github/workflows/ci.yml`), fails with 21 errors in 9 test files. Also, `pnpm/action-setup@v4` is used with no version, and `package.json` has no `packageManager`; the last CI run would show whether that fails first.
- **Impact:** with CI always red, nobody notices a new failure.
- **Root cause:** route handlers gained a second argument and the tests were not updated. Jest does not check types, so they still run.
- **Fix:** correct the calls, pin pnpm in `package.json`, and require CI before merging.

### ISS-25 A package is charged as separate dishes, not at its own price

- **Status:** CONFIRMED (code). The figures come from the seed data.
- **Evidence:** the package page adds each included dish to the cart as an ordinary line at its own price (`src/components/ui/package-customization-interface.tsx:442-497`). Nothing in order creation or pricing knows about packages (`src/app/api/orders/route.ts`, `src/lib/pricing.ts`). The seeded daily package is advertised at 35.00, and its dishes add up to 50.00. The weekly one is advertised at 220.00, and its dishes add up to 147.00.
- **Impact:** customers are overcharged or the restaurant is underpaid. ISS-01 hides this today, because the page does not open.
- **Root cause:** packages were designed as a display feature, and the order model has no package line.
- **Fix:** hide packages for launch, or add a package line to carts and orders that the server prices. This is decision D3 in the plan.

### ISS-53 Dishes cannot be switched off from the menu list, or sold out by staff

- **Status:** CONFIRMED (run) for the API; CONFIRMED (code) for the screens.
- **Evidence:** the API uses `ACTIVE` and `INACTIVE`. The menu list compares and sends lowercase (`src/components/admin/menu/menu-items-table.tsx:42-54,172-175,223`), and the API answered 400. "Sold out" is offered only in the edit form, which sends the whole dish (`menu-item-form.tsx:138-155`). For staff that returned 403, while a request with only the status returned 200.
- **Impact:** customers keep ordering food that has run out. The status badge is blank, and the Activate/Deactivate button always fails.
- **Root cause:** the TypeScript types say lowercase and the database says uppercase.
- **Fix:** use the database's values in the shared types. Add a one-tap "sold out" switch to the list that sends only the status.

### ISS-54 Delivery orders are shown to customers as pickup

- **Status:** CONFIRMED (code). I confirmed that the API returns `DELIVERY`; placing a delivery order and opening `/orders` would show the rest.
- **Evidence:** the screens compare with lowercase `'delivery'` (`src/components/orders/order-history.tsx:188`, `src/components/checkout/order-confirmation.tsx:184-194,250,348`). `src/types/index.ts:284` declares lowercase, so TypeScript does not object.
- **Impact:** order history labels every delivery "Pickup" today. Once ISS-02 is fixed, the confirmation page will tell delivery customers to collect from 123 Main Street, Toronto.
- **Root cause:** same as ISS-53.
- **Fix:** correct the shared type and every comparison, together with ISS-02.

---

## Medium

### ISS-57 A customer's page in the admin never opens

- **Status:** fixed in T-16. It was CONFIRMED (run), found during T-15: the owner got "not found" for the page and for its edit form, at every restaurant.
- **Evidence:** both pages asked their own API at one fixed address and did not send the sign-in (`src/app/admin/customers/[id]/page.tsx`, `edit/page.tsx`).
- **Impact:** an owner could not see a customer's orders or edit an account.
- **Fix:** read the database directly through `adminPage()`.

### ISS-26 Support sessions cannot open the vendor admin, or be ended

- **Status:** CONFIRMED (run).
- **Evidence:** the `/admin` guard checks only the ordinary cookie (`middleware.ts:139-142`). "End session" calls `/api/platform/impersonate` (`src/components/admin/impersonation-banner.tsx:42`), which vendor hosts block (`middleware.ts:76-83`).
- **Impact:** support staff cannot see what a vendor sees. A session lasts its full 30 minutes.
- **Fix:** accept the support cookie in the guard, and add an "end" endpoint on the vendor host.

### ISS-27 Login sends users to any address in the link

- **Status:** CONFIRMED (run). A crafted link sent me to a different site after a successful login.
- **Evidence:** `src/components/auth/login-form.tsx` passes the `redirect` value to the router unchecked.
- **Impact:** a convincing phishing link that starts on the real site.
- **Fix:** accept only paths that start with a single `/`. Check the admin and platform login pages for the same pattern.

### ISS-28 Vendor text can inject script into the storefront

- **Status:** CONFIRMED (run) that the raw tag reaches the page. That it executes is SUSPECTED; opening the page in a browser would show it. The content security policy only reports, so it would not stop it (`middleware.ts:215-217`).
- **Evidence:** the restaurant name is written into structured data with `JSON.stringify` alone (`src/app/layout.tsx:126-138`). A name containing `</script>` closes the block early.
- **Impact:** a malicious owner could run code in the browser of a customer, or of a platform admin in a support session, on that store's address. It does not cross to other stores.
- **Fix:** escape `<` in the output, then enforce the policy.

### ISS-29 Custom domain claims can block or break a domain

- **Status:** CONFIRMED (run) for the first and third points; CONFIRMED (code) for the second.
- **Evidence** (`src/app/api/admin/vendor/domain/route.ts`):
  - An unproven claim blocks everyone else forever (`:89-102`).
  - Claiming your own active domain again resets it to `PENDING` while it still routes (`:108-119`).
  - A Starter vendor can claim one, although `src/lib/plans.ts:56` lists domains as a paid feature.
- **Impact:** one vendor can block a competitor's domain by typing it.
- **Fix:** let only proven claims block others, expire the rest after 7 days, leave active domains alone, and check the plan on the server.

### ISS-30 Platform edits can wipe a vendor's settings and skip domain checks

- **Status:** CONFIRMED (run). Setting one limit removed the vendor's tagline. An unproven domain was saved and went live.
- **Evidence:** `src/app/api/admin/vendors/[id]/route.ts:195-197` replaces the whole settings value, and `:165-167` writes the domain directly. Creation does the same (`src/app/api/admin/vendors/route.ts:166`).
- **Impact:** a support change can erase a restaurant's address, hours and story.
- **Fix:** merge settings, and remove the domain field from both endpoints.

### ISS-31 Deleting a vendor destroys its orders and invoices

- **Status:** CONFIRMED (code).
- **Evidence:** `src/app/api/admin/vendors/[id]/route.ts:314` deletes the row, and the schema cascades to users, orders and invoices.
- **Impact:** one click removes financial records that you and the vendor may be required to keep.
- **Fix:** close accounts by status. Reserve deletion for an export-then-erase process.

### ISS-32 Email addresses change without confirmation

- **Status:** CONFIRMED (run) for customers; CONFIRMED (code) for owners editing other users.
- **Evidence:** `PATCH /api/users/[id]` and `PATCH /api/admin/users/[id]` (`:119-141`) save a new email at once.
- **Impact:** order emails go to the wrong person. Once password reset exists, it becomes a way to take over an account.
- **Fix:** confirm the new address before switching. Stop owners editing other people's email. Do this before adding password reset.

### ISS-33 A single order can move to any status

- **Status:** CONFIRMED (run): `PENDING → DELIVERED → PENDING` was accepted.
- **Evidence:** the single-order route checks only that the status exists (`src/app/api/admin/orders/[id]/route.ts:104-123`). The bulk route has the right rule (`src/app/api/admin/orders/route.ts:108-141`) and refused the same change.
- **Impact:** customers get false updates, and reports drift.
- **Fix:** share the bulk route's rule with the single route.

### ISS-34 Orders can be scheduled when the kitchen is closed, or on the wrong day

- **Status:** CONFIRMED (run) that the API accepted 03:00, and that the date logic fails for a Toronto browser. CONFIRMED (code) for the rest.
- **Evidence:** the server only checks that the time is in the future (`src/app/api/orders/route.ts:222`). The screen offers 11:00 to 22:00 for every vendor (`src/components/checkout/order-scheduling.tsx:69-70,213`). It reads the chosen day as UTC (`:53,64`), so west of UTC "today" is not recognised and past times are offered.
- **Impact:** orders arrive for times nobody is working.
- **Fix:** give each vendor a timezone, derive slots from its opening hours, and check them on the server. Pairs with ISS-04.

### ISS-35 A dish with orders cannot be deleted, and renames rewrite old orders

- **Status:** CONFIRMED (run): deletion returned 500, and a renamed dish changed its name on an existing order.
- **Evidence:** `src/app/api/admin/menu/items/[id]/route.ts:312-315` deletes a row that orders still link to (`prisma/schema.prisma:444`). Order lines store no dish name.
- **Impact:** an unexplained error for the vendor, and receipts that change afterwards.
- **Fix:** store the dish name on the order line. Archive dishes that have orders.

### ISS-36 Staff invitations fail until the store is published

- **Status:** CONFIRMED (run).
- **Evidence:** the accept route uses storefront access (`src/app/api/auth/accept-invitation/route.ts:59`), which is closed before publishing.
- **Impact:** an owner cannot bring in help to set up the menu, and the menu is what publishes the store.
- **Fix:** use the `admin` surface for this route.

### ISS-37 Unconfirmed signups hold a store address forever

- **Status:** CONFIRMED (run). I registered a well-known brand name without confirming an email, and the name then showed as taken.
- **Evidence:** the vendor is created at once (`src/app/api/vendors/signup/route.ts:98-138`), and nothing removes unconfirmed ones.
- **Impact:** names can be hoarded. The limit is 5 signups per hour per address.
- **Fix:** release the name after a few days without confirmation, using the scheduled job. Extend the reserved list with well-known brands.

### ISS-38 Unknown addresses show an empty Mina Kitchen site

- **Status:** CONFIRMED (run) for `www.`, a made-up subdomain and a Vercel preview address.
- **Evidence:** the page falls back to "Mina Kitchen" when no vendor is found (`src/app/layout.tsx:68`) and returns 200. Any host with two labels gets the default vendor (`src/lib/vendor.ts:50-53`).
- **Impact:** a mistyped store address looks like a broken Mina Kitchen, and search engines can index it.
- **Fix:** return a real 404 page. Send `www` to the marketing site.

### ISS-39 Mina Kitchen branding appears on other storefronts

- **Status:** CONFIRMED (run) on a second vendor's home page.
- **Evidence:** the page metadata names "Mina Kitchen" as publisher and "Chef Adebayo" as creator (`src/lib/metadata.ts:19-23,59-60`). The footer describes "African hospitality" (`src/components/navigation/footer.tsx:22`). More copies are in `src/components/subscriptions/subscription-manager.tsx:55`, `src/components/checkout/order-confirmation.tsx:381`, `src/app/menu/items/not-found.tsx:52` and `src/lib/vendor-metadata.ts:63-75`.
- **Impact:** a white-label product shows another restaurant's name, including in search results.
- **Fix:** take these from the vendor, or leave them out. Add a test that renders a second vendor's pages and fails on "Mina".

### ISS-40 The marketing site's contact form always fails

- **Status:** CONFIRMED (run): 404 "Store not found".
- **Evidence:** the marketing host allows `/contact` (`src/lib/platform-host.ts:108-110`), but `/api/contact` requires a vendor.
- **Impact:** you lose enquiries from restaurants that want to join.
- **Fix:** on that host, send the message to a platform inbox.

### ISS-41 Upload endpoints skip the usual protections and crop every image

- **Status:** CONFIRMED (code).
- **Evidence:** `src/app/api/upload/route.ts:47` and `src/app/api/admin/upload/image/route.ts:11` use `requireAdmin`, so they ignore the read-only rule for support sessions. They have no rate limit and do not store files per vendor. The second one fits every image to 800×600 (`:41`), logos and banners included.
- **Impact:** storage costs can be run up, one vendor's files cannot be cleaned up, and logos are cut.
- **Fix:** use `withVendor`, add a limit and a per-vendor folder, and choose the size by purpose.

### ISS-42 Unrelated endpoints share one rate limit

- **Status:** CONFIRMED (code). I also saw the analytics client hit its own limit with many 429 responses.
- **Evidence:** counters are keyed by caller, maximum and window only (`src/lib/rate-limit.ts:94-101,134`), so endpoints with equal limits count together. Analytics allows 120 a minute (`src/app/api/analytics/route.ts:40`).
- **Impact:** normal use of one feature can block another. Customers on a shared mobile network are most likely to feel it.
- **Fix:** add the endpoint's name to the key, and send analytics in batches.

### ISS-43 Vendor images from other sites do not load

- **Status:** CONFIRMED (run): the address saved, and the image service answered 400.
- **Evidence:** settings accept any URL (`src/app/api/admin/vendor/route.ts`), but `next.config.ts` allows four image hosts.
- **Impact:** broken logos and banners with no explanation.
- **Fix:** accept uploads only, or refuse other hosts with a clear message.

### ISS-44 Tests do not cover the browser code that is broken

- **Status:** CONFIRMED (run): 803 tests pass while checkout fails.
- **Evidence:** there are no tests under `src/hooks`. 68 tests are skipped, including the end-to-end suite (`src/__tests__/e2e-integration.test.tsx:49`) and both detail pages (`src/app/menu/items/__tests__/integration.test.tsx:47`, `src/app/packages/__tests__/integration.test.tsx:47`).
- **Impact:** green tests give false confidence.
- **Fix:** add a small set of browser tests that run against a production build.

### ISS-45 Other dependencies have known vulnerabilities

- **Status:** CONFIRMED (code).
- **Evidence:** `@sentry/nextjs` 10.55.0 (1 critical, fixed in 10.75.2), `undici` through `@vercel/blob` (5 high) and `zod` 4.3.5 (1 high, fixed in 4.6.6). The Sentry one needs the `tunnelRoute` option, which this project does not set. The rest are mostly build tools. `jsonwebtoken` is listed but not used.
- **Impact:** low today, and it grows with time.
- **Fix:** update these after ISS-07, remove unused packages, and turn on automated update requests.

### ISS-46 Vendors created by the platform have no owner

- **Status:** CONFIRMED (code).
- **Evidence:** `src/app/api/admin/vendors/route.ts:156-172` creates only the vendor. It has no user, is never published, and gets a 30-day trial where signup gives 14.
- **Impact:** a store nobody can sign in to.
- **Fix:** have the operator enter an owner's email and send an invitation. Use one trial length.

### ISS-47 Staff land on the storefront after signing in

- **Status:** CONFIRMED (code).
- **Evidence:** `src/components/auth/login-form.tsx` sends only `VENDOR_OWNER` to `/admin`.
- **Impact:** new employees think their login did not work.
- **Fix:** use the existing `isVendorAdminRole` check.

### ISS-55 A store silently stops taking orders at its monthly limit

- **Status:** CONFIRMED (run) by the second reviewer. With the counter at 500, the next order got 503, "This store is not taking new orders right now".
- **Evidence:** Starter allows 500 orders a month (`src/lib/plans.ts:80-85`), enforced at `src/app/api/orders/route.ts:304-306`. The owner sees usage only on the settings page.
- **Impact:** a busy restaurant loses orders without knowing why. Because of ISS-06, upgrading does not lift the limit.
- **Fix:** email the owner at 80% and 100%, and show a banner in the admin.

---

## Low

### ISS-48 Anyone can lock an owner out for 15 minutes

- **Status:** CONFIRMED (code). Five wrong passwords lock the account, whoever sends them (`src/app/api/auth/login/route.ts:22-23,75-90`).
- **Impact:** a nuisance that can be repeated during service hours.
- **Fix:** slow attempts down instead, or let a device that has signed in before continue.

### ISS-49 Some paths skip middleware and trust a client header

- **Status:** SUSPECTED. I found no working exploit.
- **Evidence:** any path ending in `.css`, `.png` and similar skips middleware (`middleware.ts:42-49`). The API then trusts a caller's `x-vendor-hostname` (`src/lib/auth.ts:70-73`).
- **Impact:** the vendor could be chosen by the caller on such a path. Login and role checks still apply.
- **Fix:** skip only real static folders, and never skip `/api`.

### ISS-50 Hardcoded dollar signs remain

- **Status:** CONFIRMED (code): `src/components/checkout/order-summary.tsx:294,343`, `src/components/admin/orders/order-details-view.tsx:283`, `src/lib/screen-reader.ts:109-123`.
- **Impact:** a naira price is shown in dollars on the button that places the order.
- **Fix:** use the shared currency formatter. Do it with ISS-04.

### ISS-56 The order list is wider than a laptop screen

- **Status:** fixed in T-14. It was CONFIRMED (run), found during T-13. At 1280 pixels wide the last column and the export button are cut off, and one status reads "OUT FOR_DELIVERY".
- **Evidence:** `src/components/admin/orders/orders-table.tsx`.
- **Impact:** the owner has to scroll sideways to reach the actions of an order.
- **Fix:** let the table scroll inside its card, and write the status out in full.

### ISS-51 The seed script cannot be run twice

- **Status:** CONFIRMED (run). The second run fails on a duplicate order number and leaves duplicate addresses (`prisma/seed.ts`).
- **Impact:** slows down local setup.
- **Fix:** update existing rows instead of always inserting.

### ISS-52 An old database file and stale guides are in the repository

- **Status:** CONFIRMED (code). `dev.db` is still tracked on `main` and remains in the history. `README.md` describes a single restaurant, and `DEPLOYMENT.md` describes files and pages that no longer exist (see `01-overview.md`, section 9).
- **Impact:** any personal data or password hashes in that file stay available to everyone with access.
- **Fix:** follow `docs/DEVDB_HISTORY_REMEDIATION.md`, change any password it contains, and update both guides.

---

## Checked and found sound

- **Prices** are recalculated on the server; the browser cannot set them.
- **Unsigned Paystack webhooks** are refused, and the scheduled job refuses to run without its secret.
- **Vendor scoping** held on every `withVendor` route I tried with another vendor's ids.
- **Repeated bad logins** are blocked, even from changing addresses.
- **Bulk order updates** enforce the correct status order.
- **Migrations** build an empty database with no difference from the schema.
