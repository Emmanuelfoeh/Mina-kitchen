/**
 * Create or promote a platform PLATFORM_ADMIN.
 *
 *   pnpm platform-admin:create you@example.com
 *   pnpm platform-admin:create you@example.com 'YourPassword123'
 *   PLATFORM_ADMIN_EMAIL=you@example.com pnpm platform-admin:create
 *
 * Deliberately a script and not an API route. Nothing in the application can
 * grant PLATFORM_ADMIN — `userSchema` restricts role to CUSTOMER/VENDOR_OWNER precisely
 * so the privilege cannot be self-assigned over HTTP. Running this requires
 * database credentials, so it confers no access the operator did not already
 * have; it just does the job correctly (proper bcrypt cost, vendor binding,
 * password validation) instead of by hand-written SQL.
 *
 * Idempotent: run it again on the same email to promote, or to reset the
 * password by passing a new one.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';

import bcrypt from 'bcryptjs';

import { db, closeDb } from '../src/lib/db';
import { BCRYPT_COST } from '../src/lib/auth';
import { platformHost } from '../src/lib/platform-host';
import { passwordSchema } from '../src/lib/validations';

/** A password that satisfies passwordSchema, for when none is supplied. */
function generatePassword(): string {
  // 24 hex chars plus the character classes the policy requires.
  return `Aa1${randomBytes(12).toString('hex')}`;
}

async function main(): Promise<void> {
  const email = (process.argv[2] || process.env.PLATFORM_ADMIN_EMAIL || '')
    .toLowerCase()
    .trim();

  if (!email || !email.includes('@')) {
    throw new Error(
      'An email is required.\n' +
        '  pnpm platform-admin:create you@example.com [password]'
    );
  }

  const suppliedPassword =
    process.argv[3] || process.env.PLATFORM_ADMIN_PASSWORD || '';
  const generated = !suppliedPassword;
  const password = suppliedPassword || generatePassword();

  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    throw new Error(
      `Password rejected: ${parsed.error.issues.map(i => i.message).join('; ')}`
    );
  }

  // A PLATFORM_ADMIN still needs a vendor row to satisfy the foreign key, but is
  // exempt from vendor binding in getAuthUser, so it operates across all of
  // them. The default vendor is the natural home.
  const vendor =
    (await db.vendor.findUnique({ where: { subdomain: 'default' } })) ??
    (await db.vendor.findFirst({ orderBy: { createdAt: 'asc' } }));

  if (!vendor) {
    throw new Error(
      'No vendor exists yet. Run `pnpm db:seed` first, then re-run this.'
    );
  }

  // The console looks an operator up by email alone, so there must never be two
  // with the same one.
  const select = { id: true, role: true } as const;
  const existing =
    (await db.user.findFirst({
      where: { email, role: 'PLATFORM_ADMIN' },
      select,
    })) ??
    (await db.user.findFirst({
      where: { email, vendorId: vendor.id },
      select,
    }));

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        role: 'PLATFORM_ADMIN',
        disabledAt: null,
        // Only reset the password when one was explicitly supplied; a bare
        // promotion should not lock the person out of their existing password.
        ...(generated ? {} : { passwordHash, passwordChangedAt: new Date() }),
      },
    });

    console.log(
      existing.role === 'PLATFORM_ADMIN'
        ? `Already a super admin: ${email}`
        : `Promoted ${email} from ${existing.role} to PLATFORM_ADMIN`
    );
    if (!generated) {
      console.log('Password updated. Other sessions have been signed out.');
    }
  } else {
    await db.user.create({
      data: {
        email,
        name: email.split('@')[0],
        passwordHash,
        role: 'PLATFORM_ADMIN',
        vendorId: vendor.id,
      },
    });

    console.log(`Created super admin: ${email}`);
    if (generated) {
      console.log(`\n  Generated password: ${password}`);
      console.log('  Store it now — it is not recoverable.\n');
    }
  }

  console.log(`Vendor: ${vendor.name} (${vendor.subdomain})`);
  const host = platformHost();
  console.log(
    host
      ? `Sign in at https://${host}/platform/login`
      : 'In development, sign in at http://admin.localhost:3000/platform/login.\n' +
          'Anywhere else, set PLATFORM_ADMIN_HOST first.'
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
