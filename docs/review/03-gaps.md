# Mina Kitchen: gaps

Phase 3 of the production-readiness review. Reviewed at commit `0a27848` on branch `multi-vendors`, on 2026-12-24.

This file lists what is **not built yet**. Things that are built but broken are in `02-issues.md`, and I point there instead of repeating them.

## How to read this

- **Launch** means the platform should not take real restaurants without it. **Later** means it can wait.
- **Inferred** marks a feature I am assuming you want, because the product seems to need it. Nothing in the code or your messages asks for it. Please confirm or strike these.
- All evidence was traced in the code unless I say I ran it.

## Summary

| ID     | Gap                                                        | Launch or later   | Inferred |
| ------ | ---------------------------------------------------------- | ----------------- | -------- |
| GAP-01 | Tips are always zero                                       | Later             |          |
| GAP-02 | The analytics report returns invented zeros                | Later             |          |
| GAP-03 | Sent notifications are not recorded                        | Later             |          |
| GAP-04 | Leftover endpoints and an empty page folder                | Later             |          |
| GAP-05 | Terms and privacy pages do not exist                       | **Launch**        |          |
| GAP-06 | Meal subscriptions cannot be started or fulfilled          | **Launch** (hide) |          |
| GAP-07 | Contact messages have no screen                            | Later             |          |
| GAP-08 | Package category links do nothing                          | Later             |          |
| GAP-09 | Restaurants are not told about new orders                  | **Launch**        |          |
| GAP-10 | Nobody can reset a forgotten password                      | **Launch**        |          |
| GAP-11 | Restaurants cannot set their own tax, fees, address, hours | **Launch**        |          |
| GAP-12 | Signup does not offer to send the email again              | Later             |          |
| GAP-13 | Restaurants get no warning before suspension               | **Launch**        | Yes      |
| GAP-14 | Customers are not told how to pay                          | **Launch**        | Yes      |
| GAP-15 | Custom domains stop at the database                        | Later (hide)      |          |
| GAP-16 | Restaurants cannot pause orders or limit delivery area     | Later             | Yes      |
| GAP-17 | Orders cannot be cancelled by the customer                 | Later             | Yes      |
| GAP-18 | Accounts cannot be closed or exported                      | Later             | Yes      |
| GAP-19 | Store addresses need wildcard DNS and certificates         | **Launch**        |          |
| GAP-20 | No separate test environment                               | **Launch**        |          |
| GAP-21 | No merge gate and no browser tests                         | **Launch**        |          |
| GAP-22 | Nothing runs the billing sweep                             | **Launch**        |          |
| GAP-23 | Server errors do not reach Sentry, and nothing alerts you  | **Launch**        |          |
| GAP-24 | Backups are assumed, not tested                            | **Launch**        |          |
| GAP-25 | Shared rate limiting is not set up                         | **Launch**        |          |
| GAP-26 | Missing settings are not caught at startup                 | **Launch**        |          |
| GAP-27 | No verified sending domain for email                       | **Launch**        |          |
| GAP-28 | No runbook for releases, rollback or incidents             | **Launch**        |          |
| GAP-29 | The content security policy only reports                   | Later             |          |
| GAP-30 | No load test                                               | Later             |          |

17 are needed for launch and 13 can wait.

---

## 1. Stubs

### GAP-01 Tips are always zero (Later)

- **Exists:** a `tip` column on orders, and `tip: 0, // TODO` in `src/app/api/orders/route.ts:262`.
- **Missing:** any way to add a tip.
- **Why:** useful income for restaurants, but you do not handle the payment, so it changes little today.

### GAP-02 The analytics report returns invented zeros (Later)

- **Exists:** `generateAnalyticsReport` (`src/lib/analytics-export.ts:55-92`) ignores its dates and returns a fixed "mock report".
- **Missing:** real data. Nothing imports the file.
- **Why:** harmless while unused. Delete it so nobody connects it by mistake.

### GAP-03 Sent notifications are not recorded (Later)

- **Exists:** `storeNotification` (`src/lib/notifications.ts:428-447`) writes a log line that production drops.
- **Missing:** a record of what was sent to whom.
- **Why:** it answers "I never got my email". The Resend dashboard covers this at first.

### GAP-04 Leftover endpoints and an empty page folder (Later)

- **Exists:** `/api/menu/test-data` (switched off in production), `/api/auth/admin/login` (always answers "gone"), `/api/upload` (no screen calls it) and an empty `src/app/admin/test-orders` folder.
- **Missing:** nothing. They should be removed.
- **Why:** less to maintain and protect. `/api/upload` also has the weaknesses in ISS-41.

## 2. Broken links

### GAP-05 Terms and privacy pages do not exist (Launch)

- **Exists:** a footer link to `/terms` (`src/components/navigation/footer.tsx:117`) that returns 404.
- **Missing:** terms for restaurants, terms for customers, a privacy policy, and agreement to them at signup.
- **Why:** you will hold names, phone numbers and addresses on behalf of other businesses, and charge them money. Paystack may also ask for these pages. The wording needs a lawyer or a trusted template, not me.

### GAP-06 Meal subscriptions cannot be started or fulfilled (Launch: hide)

- **Exists:** database tables, an API, a `/subscriptions` page and a setup form.
- **Missing:** the form sits inside `PackageCustomizationModal`, which no page shows. No job creates the orders, no vendor screen lists subscribers, and no payment is attached. `nextDelivery` is only ever shown back to the customer.
- **Why:** a customer could believe food is coming when no one has been told. Hide it for launch (decision D3).

### GAP-07 Contact messages have no screen (Later)

- **Exists:** `POST /api/contact` stores an `Inquiry` and emails the restaurant.
- **Missing:** a page that lists them.
- **Why:** if the email fails, the message is lost to the restaurant. Acceptable at launch once email works.

### GAP-08 Package category links do nothing (Later)

- **Exists:** links such as `/packages?type=family` on the package "not found" page (`src/app/packages/not-found.tsx:90-101`).
- **Missing:** the package list ignores `type`, and those categories do not exist.
- **Why:** a small dead end. Remove the links.

## 3. Incomplete features

### GAP-09 Restaurants are not told about new orders (Launch)

- **Exists:** the customer gets a confirmation email.
- **Missing:** any message to the restaurant. The order list does not refresh on a timer either (`src/hooks/queries/use-admin-queries.ts:51-80`); it updates when someone returns to the tab.
- **Why:** an order nobody sees is an order nobody cooks. At minimum: an email to the restaurant, plus a list that refreshes every 15 to 30 seconds with a sound.

### GAP-10 Nobody can reset a forgotten password (Launch)

- **Exists:** a password change for people who are already signed in.
- **Missing:** a "forgot password" link, email and page. `/auth/forgot-password` is a 404.
- **Why:** without it, every forgotten password becomes a manual database edit for you. Fix ISS-32 (unconfirmed email changes) first.

### GAP-11 Restaurants cannot set their own tax, fees, address and hours (Launch)

- **Exists:** settings already hold an address and opening hours, and a currency per vendor.
- **Missing:** tax rate, delivery fee, timezone, and whether they offer delivery or pickup. Checkout uses none of what is stored.
- **Why:** this is the feature behind ISS-04 and ISS-34. Without it the platform only suits Ontario.

### GAP-12 Signup does not offer to send the email again (Later)

- **Exists:** a "send again" button on the onboarding page, which an unconfirmed owner can reach by signing in.
- **Missing:** the same button on the screen shown right after signup, and an obvious way to correct a mistyped address.
- **Why:** an owner whose email never arrives may not think of signing in. It is small, so it travels with ISS-37 in the plan.

### GAP-13 Restaurants get no warning before suspension (Launch) — inferred

- **Exists:** the billing sweep suspends a store when its trial or grace period ends.
- **Missing:** an email before the trial ends, when a payment fails, and when a store is suspended.
- **Why:** otherwise a store closes without notice, possibly in the middle of service.

### GAP-14 Customers are not told how to pay (Launch) — inferred

- **Exists:** checkout says "our team will contact you after order confirmation to arrange payment. You can pay by cash, e-transfer..." (`src/components/checkout/order-summary.tsx:318-319`).
- **Missing:** each restaurant's real payment details. "E-transfer" is a Canadian term.
- **Why:** with payment outside the platform, clear instructions decide whether the restaurant is paid. A payment note in settings, shown at checkout and in the email, is enough.

### GAP-15 Custom domains stop at the database (Later: hide)

- **Exists:** claim, DNS proof and activation.
- **Missing:** activation only updates a row. Nothing adds the domain to Vercel, so there is no certificate and the site does not open. The proof record is also still named `_minakitchen-verify` (`src/lib/domains.ts:19`).
- **Why:** it is a paid feature, but every store also has a subdomain. Hide it until it works end to end, and fix ISS-29 at the same time.

### GAP-16 Restaurants cannot pause orders or limit their delivery area (Later) — inferred

- **Exists:** single dishes can be marked sold out through the edit form, by owners only (ISS-53).
- **Missing:** a "not taking orders now" switch, a minimum order, and a delivery radius or list of areas.
- **Why:** kitchens get busy. Until this exists, switching off delivery (GAP-11) is the workaround.

### GAP-17 Orders cannot be cancelled by the customer (Later) — inferred

- **Exists:** the restaurant can cancel.
- **Missing:** a customer request to cancel while the order is still pending, and a reason shown to the customer.
- **Why:** a phone call works at first.

### GAP-18 Accounts cannot be closed or exported (Later) — inferred

- **Exists:** a `vendor:delete` permission that nothing uses, and CSV exports of orders and customers.
- **Missing:** closing a store, deleting a customer account, and exporting personal data.
- **Why:** privacy laws in Canada, Nigeria, Ghana, the UK and the EU give people rights over their data. Handle requests by hand at launch, and say how in the privacy policy.

## 4. Production readiness

### GAP-19 Store addresses need wildcard DNS and certificates (Launch)

- **Exists:** code that reads the store from the hostname.
- **Missing:** a wildcard domain such as `*.yourplatform.com`. Vercel's guide asks you to [point the domain at Vercel's nameservers](https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains), or to delegate the certificate check to Vercel if your DNS stays elsewhere.
- **Why:** without it, a new store's address does not open. It also depends on choosing a domain (decision D1).

### GAP-20 No separate test environment (Launch)

- **Exists:** one deployment from `main`, and one Neon database as far as I know.
- **Missing:** a staging site with its own database, and separate databases for preview builds.
- **Why:** every preview build applies migrations to whichever database it is given (ISS-23).

### GAP-21 No merge gate and no browser tests (Launch)

- **Exists:** a CI file that cannot pass today (ISS-24), and an end-to-end suite that is skipped.
- **Missing:** a green pipeline required for merging, and a few tests that use the built app in a browser: order as a customer, handle it as a vendor, sign up, and operate as the platform admin.
- **Why:** 803 passing tests did not notice that checkout, dish pages and the console are broken.

### GAP-22 Nothing runs the billing sweep (Launch)

- **Exists:** a protected endpoint, `/api/cron/billing-sweep`.
- **Missing:** a schedule. `vercel.json` does not exist, although `DEPLOYMENT.md:489` shows what it should contain. On Vercel's Hobby plan a cron job can [run only once a day](https://vercel.com/docs/cron-jobs/usage-and-pricing), and an hourly schedule fails at deployment.
- **Why:** trials never end, and unpaid stores are never suspended.

### GAP-23 Server errors do not reach Sentry, and nothing alerts you (Launch)

- **Exists:** Sentry is installed and catches errors nobody handled (`instrumentation.ts`). `/api/health` checks the database.
- **Missing:** 59 API route files catch their own errors, nearly all of them only print the error, and no server code reports to Sentry (the one call is in `src/lib/error-utils.ts:263`, the browser's error helper). There is no request id, no uptime monitor and no alert. Production also drops `info` logs, including "order created" and billing events.
- **Why:** a failing checkout would be invisible until a restaurant phones you.

### GAP-24 Backups are assumed, not tested (Launch)

- **Exists:** Neon keeps history for a period that depends on your plan. `DEPLOYMENT.md:397` says "most providers handle this automatically".
- **Missing:** a known retention period, a copy outside Neon, and one practised restore.
- **Why:** you will hold other businesses' orders. A backup that has never been restored is a guess.

### GAP-25 Shared rate limiting is not set up (Launch)

- **Exists:** full support for Upstash Redis, with a fallback to counters in memory.
- **Missing:** the Redis database and its keys. `/api/health` shows `degraded` without them.
- **Why:** on Vercel each server instance counts separately, so login and signup limits are much weaker than they look.

### GAP-26 Missing settings are not caught at startup (Launch)

- **Exists:** clear failures for `DATABASE_URL` and `JWT_SECRET`, and an `.env.example` that lists about 30 settings.
- **Missing:** one check that production has every required setting and that they agree with each other.
- **Why:** a missing key currently leads to emails that are never sent (ISS-20) and billing that can be forged (ISS-05).

### GAP-27 No verified sending domain for email (Launch)

- **Exists:** Resend code whose default sender is Resend's shared test address (`src/lib/notifications.ts:57`).
- **Missing:** your own domain verified in Resend, with its DNS records.
- **Why:** verification, invitation and order emails would be rejected or land in spam.

### GAP-28 No runbook for releases, rollback or incidents (Launch)

- **Exists:** `DEPLOYMENT.md`, partly out of date.
- **Missing:** short steps for releasing, undoing a release, restoring data, changing a leaked secret, suspending a store, and who gets the alert.
- **Why:** these are needed at the worst moment, when there is no time to work them out.

### GAP-29 The content security policy only reports (Later)

- **Exists:** a complete policy in report-only mode, with a switch, `CSP_ENFORCE` (`middleware.ts:215`).
- **Missing:** an address that collects the reports, and turning it on.
- **Why:** a second line of defence for problems such as ISS-28. Fix that one directly first.

### GAP-30 No load test (Later)

- **Exists:** sensible indexes and paged lists. Locally, pages answered in about 10 ms with very little data.
- **Missing:** a test with realistic data and many customers at once, and confirmation that Neon's pooled connection address is used.
- **Why:** not a risk with the first few restaurants. Check the pooled address when you set up production.
